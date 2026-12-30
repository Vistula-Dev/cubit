import { TurnClock } from '../workItems/TurnClock.ts'
import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import {
  conversationActivityTitleMax,
  conversationTextMax,
  type ConversationActivity,
  type ConversationMessage,
  type ConversationPermission,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'
import {
  implementationPlanSchema,
  implementationPlanSections
} from '../../shared/workItems/implementationPlan.ts'
import { extractImplementationPlan } from '../../shared/workItems/planning.ts'
import type {
  FinishedTurnStatus,
  RuntimeActivityItem,
  runtimeMessageSchema
} from '../providers/runtimeMessages.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { describeActivityItem, type ActivityDescription } from './describeActivityItem.ts'
import type { TurnRequest } from './TurnRequest.ts'

type RequestId = number | string
type MessagePhase = 'commentary' | 'final_answer'
type ProgressMessage = Extract<
  z.infer<typeof runtimeMessageSchema>,
  {
    method:
      | 'item/commandExecution/outputDelta'
      | 'item/mcpToolCall/progress'
      | 'item/reasoning/summaryTextDelta'
  }
>

const progressActivities = {
  'item/commandExecution/outputDelta': { type: 'command', title: 'Command output' },
  'item/mcpToolCall/progress': { type: 'tool', title: 'Tool progress' },
  'item/reasoning/summaryTextDelta': { type: 'reasoning', title: 'Reasoning summary' }
} as const satisfies Record<ProgressMessage['method'], Pick<ConversationActivity, 'type' | 'title'>>

/** One Turn while its agent works: the saved record and everything that is dropped with it. */
export class ActiveTurn {
  readonly clock = new TurnClock()
  readonly record: ConversationTurnRecord
  readonly permission: ConversationPermission
  readonly directory: string
  /** Resolves once the provider accepted the Turn, or failed to. */
  readonly ready = Promise.withResolvers<void>()
  readonly finished = Promise.withResolvers<void>()
  readonly pendingPermissions = new Map<string, { requestId: RequestId; key: string }>()
  /** Cancels the steps before the provider has the Turn. */
  startup?: AbortController
  /** Set once a stop was asked for. An error means that Cubit, not the user, stopped the Turn. */
  stop?: { error: unknown }
  finishing?: Promise<void>
  attachmentDirectory?: string
  outputLimitExceeded = false
  private readonly planningIsAbsurd: boolean
  private readonly assistantItems = new Map<string, string>()
  private readonly messagePhases = new Map<string, MessagePhase>()
  /** The files that each announced file change writes to. */
  private readonly changedPaths = new Map<string, string[]>()
  private finalItemId?: string
  private planError?: string

  constructor(request: TurnRequest) {
    const { prompt, run, attachments = [], executionInput, method } = request
    const now = new Date().toISOString()
    this.permission = request.permission
    this.directory = request.cwd
    this.planningIsAbsurd = request.planningIsAbsurd ?? false
    this.record = {
      id: randomUUID(),
      messages: [newMessage('user', prompt, now)],
      activities: [],
      ...(executionInput ? { executionInput: structuredClone(executionInput) } : {}),
      ...(method ? { method: { ...method, dispatched: [] } } : {}),
      promptOrigin: request.promptOrigin ?? 'user',
      attachmentNames: attachments.map(({ name }) => name),
      attachmentMimeTypes: attachments.map(({ mimeType }) => mimeType),
      timing: this.clock.snapshot,
      runId: run?.id ?? null,
      status: 'starting',
      error: null,
      createdAt: now,
      updatedAt: now
    }
  }

  get finalAssistantText(): string {
    const id =
      this.finalItemId ??
      [...this.assistantItems.keys()]
        .reverse()
        .find((itemId) => this.messagePhases.get(itemId) !== 'commentary')
    return id ? (this.assistantItems.get(id) ?? '') : ''
  }

  /** Notes which part of the answer a message is. */
  noteMessagePhase(
    { id, phase }: { id: string; phase?: MessagePhase | null },
    completed: boolean
  ): void {
    if (phase) this.messagePhases.set(id, phase)
    if (completed && phase === 'final_answer') this.finalItemId = id
  }

  /** Writes one message of the answer, and returns null if the answer became too long. */
  writeAssistantText(
    itemId: string,
    text: string,
    append: boolean
  ): { append: boolean; text: string } | null {
    const lastItem = [...this.assistantItems.keys()].at(-1)
    const isAppend = append && (!this.assistantItems.has(itemId) || lastItem === itemId)
    const next = append ? (this.assistantItems.get(itemId) ?? '') + text : text
    const content = [...new Map(this.assistantItems).set(itemId, next).values()].join('\n\n')
    if (content.length > conversationTextMax) {
      this.outputLimitExceeded = true
      return null
    }
    this.assistantItems.set(itemId, next)
    const assistant = this.assistantMessage
    const previous = assistant?.content ?? ''
    if (assistant) assistant.content = content
    else this.record.messages.push(newMessage('assistant', content))
    return {
      append: isAppend,
      text: isAppend ? content.slice(previous.length) : content
    }
  }

  recordPlan(text: string): void {
    const plan = implementationPlanSchema.safeParse(text)
    this.planError = plan.success
      ? undefined
      : 'The agent returned an empty or oversized implementation plan. Ask it to generate the plan again.'
    this.record.implementationPlan = plan.data
  }

  /** Moves a plan written in the answer to the record. Returns why the Turn has no valid plan. */
  resolvePlan(): string | undefined {
    const assistant = this.assistantMessage
    const plan = assistant && extractImplementationPlan(assistant.content, this.planningIsAbsurd)
    if (plan) {
      this.record.implementationPlan ??= plan
      const confirmation = assistant.content
        .slice(0, assistant.content.search(/^## Scope\s*$/m))
        .trim()
      assistant.content = confirmation || 'Implementation plan created.'
    }
    if (this.record.implementationPlan) {
      if (!assistant?.content.trim())
        this.record.messages.push(newMessage('assistant', 'Implementation plan created.'))
      return undefined
    }
    const hasSections = implementationPlanSections.some((section) =>
      new RegExp(`^## ${section}\\s*$`, 'm').test(assistant?.content ?? '')
    )
    return hasSections
      ? 'The Implementation Plan has invalid or out-of-order sections. Ask the agent to regenerate it.'
      : this.planError
  }

  recordItem(item: RuntimeActivityItem, completed: boolean): void {
    if (item.type === 'fileChange')
      this.changedPaths.set(
        item.id,
        item.changes.flatMap(({ path, kind }) => (kind.move_path ? [path, kind.move_path] : [path]))
      )
    const existing = this.findActivity(item.id)
    const description = describeActivityItem(item, completed, existing?.detail)
    if (existing)
      Object.assign(existing, limited(description), { updatedAt: new Date().toISOString() })
    else this.addActivity({ providerItemId: item.id, ...description })
  }

  /** Whether a file change is known to write inside the workspace only. */
  changesWorkspaceOnly({
    itemId,
    grantRoot
  }: {
    itemId: string
    grantRoot?: string | null
  }): boolean {
    const paths = this.changedPaths.get(itemId)
    return (
      !!paths?.length &&
      [...paths, ...(grantRoot ? [grantRoot] : [])].every((path) =>
        isInsideWorkspace(this.directory, path)
      )
    )
  }

  appendActivity({ method, params }: ProgressMessage): void {
    const text = 'delta' in params ? params.delta : `\n${params.message}`
    const existing = this.findActivity(params.itemId)
    if (existing) {
      existing.detail = `${existing.detail}${text}`.slice(0, conversationTextMax)
      existing.updatedAt = new Date().toISOString()
    } else
      this.addActivity({
        providerItemId: params.itemId,
        ...progressActivities[method],
        status: 'inProgress',
        detail: text
      })
  }

  addActivity({
    providerItemId = null,
    ...description
  }: ActivityDescription & { providerItemId?: string | null }): ConversationActivity {
    const now = new Date().toISOString()
    const activity = {
      id: randomUUID(),
      providerItemId,
      ...limited(description),
      createdAt: now,
      updatedAt: now
    }
    this.record.activities.push(activity)
    return activity
  }

  closeActivities(status: FinishedTurnStatus): void {
    const now = new Date().toISOString()
    for (const activity of this.record.activities)
      if (activity.status === 'pending')
        Object.assign(activity, { status: 'declined', updatedAt: now })
      else if (status !== 'completed' && activity.status === 'inProgress')
        Object.assign(activity, { status: 'failed', updatedAt: now })
  }

  private get assistantMessage(): ConversationMessage | undefined {
    return this.record.messages.find(({ role }) => role === 'assistant')
  }

  private findActivity(providerItemId: string): ConversationActivity | undefined {
    return this.record.activities.find((activity) => activity.providerItemId === providerItemId)
  }
}

/** Cuts texts from a provider to the lengths that a Conversation can be saved with. */
function limited(description: ActivityDescription): ActivityDescription {
  return {
    ...description,
    title: description.title.slice(0, conversationActivityTitleMax) || 'Agent activity',
    detail: description.detail.slice(0, conversationTextMax)
  }
}

function newMessage(
  role: ConversationMessage['role'],
  content: string,
  createdAt = new Date().toISOString()
): ConversationMessage {
  return { id: randomUUID(), role, content, createdAt }
}
