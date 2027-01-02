import { TurnClock } from '../workItems/TurnClock.ts'
import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import type { ContextChip } from '../../shared/contextChips.ts'
import {
  conversationActivityTitleMax,
  conversationTextMax,
  type ConversationActivity,
  type ConversationMessage,
  type ConversationPermission,
  type ConversationTurnRecord,
  type TurnEnd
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
import {
  describeActivityItem,
  fileChangePaths,
  type ActivityDescription
} from './describeActivityItem.ts'
import type {
  ContextBudgetEstimate,
  ContinuationRequirement,
  TurnFailureKind
} from './CompactionPolicy.ts'
import type { AttachmentPaths } from './continuationRecords.ts'
import type { SteerRequest, TurnRequest } from './TurnRequest.ts'
import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import type { RuntimeInput } from '../providers/AgentRuntimeProcess.ts'
import type { ThreadContext } from '../providers/threadContext.ts'
import type { ConversationSkill } from '../../shared/conversations.ts'

export interface PreparedAttachments {
  /** Images of this Turn, which are sent inline. */
  readonly inputs: RuntimeInput[]
  /** The path of every file of this Turn, so that the agent also finds an image again later. */
  readonly paths: string[]
  /** The saved files of every Turn by its ID. The agent may read exactly these. */
  readonly saved: AttachmentPaths
}

export interface PreparedTurnDispatch {
  readonly request: TurnRequest
  readonly connection: RuntimeConnection
  readonly threadId: string
  readonly existing: boolean
  readonly target: ConversationModelTarget | null
  readonly epoch: number
  readonly input: RuntimeInput[]
  readonly attachments: PreparedAttachments
  /** Set if the input hands retained records to a new session. */
  readonly handoff?: { revision: string | null }
  readonly skills: readonly (ConversationSkill & { path: string })[]
  context: ThreadContext
  pending: ContextBudgetEstimate
  readonly budget: (existing: boolean) => ContextBudgetEstimate
}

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
  readonly concludeReview: TurnRequest['concludeReview']
  /** Resolves once the provider accepted the Turn, or failed to. */
  readonly ready = Promise.withResolvers<void>()
  readonly finished = Promise.withResolvers<void>()
  readonly pendingPermissions = new Map<string, { requestId: RequestId; key: string }>()
  /** Cancels the steps before the provider has the Turn. */
  startup?: AbortController
  /** Cancels an asynchronous overflow recovery attempt for this Turn. */
  recoveryController?: AbortController
  /** Tracks an in-flight asynchronous overflow recovery before `finishTurn` runs. */
  recovery?: Promise<void>
  /** Set once the Turn has to end early. An error means that it failed. */
  stop?: { endedBy?: TurnEnd; error?: unknown }
  finishing?: Promise<void>
  /** A message being delivered must finish before the Turn finishes. */
  steering?: Promise<void>
  hasContextFile = false
  outputLimitExceeded = false
  compactionAttempts = 0
  recoveryAttempts = 0
  continuationRequirement?: ContinuationRequirement
  lastFailureKind?: TurnFailureKind
  dispatchState?: PreparedTurnDispatch
  private executed = false
  private readonly planningIsAbsurd: boolean
  private readonly assistantItems = new Map<string, string>()
  private lastAssistantItem?: string
  private readonly activitiesByItem = new Map<string, ConversationActivity>()
  private readonly messagePhases = new Map<string, MessagePhase>()
  /** The latest announced runtime item for each provider item ID. */
  private readonly announcedItems = new Map<string, RuntimeActivityItem>()
  private finalItemId?: string
  private planError?: string

  constructor(request: TurnRequest) {
    const {
      prompt,
      run,
      attachments = [],
      context,
      executionInput,
      method,
      researchBaseline
    } = request
    const now = new Date().toISOString()
    this.permission = request.permission
    this.directory = request.cwd
    this.concludeReview = request.concludeReview
    this.planningIsAbsurd = request.planningIsAbsurd ?? false
    this.record = {
      id: randomUUID(),
      messages: [newMessage('user', prompt, now, context)],
      activities: [],
      ...(executionInput ? { executionInput: structuredClone(executionInput) } : {}),
      ...(method ? { method: { ...method, dispatched: [] } } : {}),
      ...(researchBaseline !== undefined ? { researchBaseline } : {}),
      promptOrigin: request.promptOrigin ?? 'user',
      permission: request.permission,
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

  get hasAssistantMessage(): boolean {
    return this.assistantItems.size > 0
  }

  /** Whether this Turn already produced output, tool activity, or interactive requests. */
  get hasExecutionEvidence(): boolean {
    return this.executed
  }

  /** Records that the runtime already started executing or producing output for this Turn. */
  noteExecution(): void {
    this.executed = true
  }

  get finalAssistantText(): string {
    const id =
      this.finalItemId ??
      [...this.assistantItems.keys()]
        .reverse()
        .find((itemId) => this.messagePhases.get(itemId) !== 'commentary')
    return id ? (this.assistantItems.get(id) ?? '') : ''
  }

  /** Adds a message that the runtime accepted while the Turn was running. */
  addSteeredMessage({ id, prompt, context, attachments = [] }: SteerRequest): void {
    // Starting the Turn over, as after an overflow, would send only its first message again.
    this.executed = true
    this.record.messages.push({
      ...newMessage('user', prompt, undefined, context),
      id,
      ...(attachments.length
        ? {
            attachmentNames: attachments.map(({ name }) => name),
            attachmentMimeTypes: attachments.map(({ mimeType }) => mimeType)
          }
        : {})
    })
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
    this.executed = true
    const previous = this.assistantItems.get(itemId)
    const assistant = this.assistantMessage
    const separator = previous === undefined && assistant ? '\n\n' : ''
    const delta = separator + text
    const removed = append ? 0 : (previous?.length ?? 0)
    // The saved message already tracks the combined length, including paragraph breaks.
    if ((assistant?.content.length ?? 0) - removed + delta.length > conversationTextMax) {
      this.outputLimitExceeded = true
      return null
    }
    if (previous === undefined) this.lastAssistantItem = itemId
    this.assistantItems.set(itemId, append ? (previous ?? '') + text : text)
    const isAppend = append && this.lastAssistantItem === itemId
    const content = isAppend
      ? (assistant?.content ?? '') + delta
      : [...this.assistantItems.values()].join('\n\n')
    if (assistant) assistant.content = content
    else this.record.messages.push(newMessage('assistant', content))
    return { append: isAppend, text: isAppend ? delta : content }
  }

  recordPlan(text: string): void {
    this.executed = true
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
    this.executed = true
    this.announcedItems.set(item.id, item)
    const existing = this.findActivity(item.id)
    const description = describeActivityItem(item, completed, existing?.detail)
    if (existing)
      Object.assign(existing, limited(description), { updatedAt: new Date().toISOString() })
    else this.addActivity({ providerItemId: item.id, ...description })
  }

  /** Returns the latest announced runtime item for a provider item ID. */
  announcedItem(itemId: string): RuntimeActivityItem | undefined {
    return this.announcedItems.get(itemId)
  }

  /** Whether a file change is known to write inside the workspace only. */
  changesWorkspaceOnly({
    itemId,
    grantRoot
  }: {
    itemId: string
    grantRoot?: string | null
  }): boolean {
    const paths = fileChangePaths(this.announcedItems.get(itemId))
    return (
      paths.length > 0 &&
      [...paths, ...(grantRoot ? [grantRoot] : [])].every((path) =>
        isInsideWorkspace(this.directory, path)
      )
    )
  }

  appendActivity({ method, params }: ProgressMessage): boolean {
    this.executed = true
    const existing = this.findActivity(params.itemId)
    if (existing && existing.detail.length >= conversationTextMax) return false
    const text = 'delta' in params ? params.delta : `\n${params.message}`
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
    return true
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
    if (providerItemId !== null && !this.activitiesByItem.has(providerItemId))
      this.activitiesByItem.set(providerItemId, activity)
    this.record.activities.push(activity)
    return activity
  }

  closeActivities(status: FinishedTurnStatus): void {
    const now = new Date().toISOString()
    for (const activity of this.record.activities)
      if (activity.status === 'pending')
        Object.assign(activity, { status: 'expired', updatedAt: now })
      else if (status !== 'completed' && activity.status === 'inProgress')
        Object.assign(activity, { status: 'failed', updatedAt: now })
  }

  private get assistantMessage(): ConversationMessage | undefined {
    return this.record.messages.find(({ role }) => role === 'assistant')
  }

  private findActivity(providerItemId: string): ConversationActivity | undefined {
    return this.activitiesByItem.get(providerItemId)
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
  createdAt = new Date().toISOString(),
  context?: ContextChip[]
): ConversationMessage {
  return {
    id: randomUUID(),
    role,
    content,
    ...(context?.length ? { context: structuredClone(context) } : {}),
    createdAt
  }
}
