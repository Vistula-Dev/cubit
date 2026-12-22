import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { executionInputContext } from '../../shared/executionInput.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import {
  conversationTitleFromPrompt,
  isConversationTurnActive,
  type ConversationActivity,
  type Conversation,
  type ConversationModelTarget,
  type ConversationRecord,
  type ConversationTurnRecord,
  type ConversationPermission,
  type PermissionDecision
} from '../../shared/conversations.ts'
import {
  runtimeMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema,
  type ElicitationRequestedSchema
} from '../providers/runtimeMessages.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { ActiveTurn, type FinishedTurnStatus } from './ActiveTurn.ts'
import { mergeCitations } from './mergeCitations.ts'
import { stringifyDetail } from './describeActivityItem.ts'
import type { TurnRequest } from './TurnRequest.ts'
import { cubitMethodInstructions, methodInputs } from '../../shared/skillMethods.ts'

type ChangeListener = (conversation: Conversation) => Promise<void> | void

type TurnInput =
  | { type: 'skill'; name: string; path: string }
  | { type: 'text'; text: string }
  | { type: 'image' | 'audio'; url: string }

type ApprovalRequest = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { id: string | number; params: { turnId: string } }
>
type ElicitationRequest = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { method: 'mcpServer/elicitation/request' }
>
type RuntimeItem = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { method: 'item/started' | 'item/completed' }
>['params']['item']
type ApprovalDecision = 'approve' | 'remembered' | 'ask' | 'decline'

const approvalStatuses = {
  approve: 'completed',
  remembered: 'completed',
  ask: 'pending',
  decline: 'declined'
} as const satisfies Record<ApprovalDecision, ConversationActivity['status']>

const agentOutputSchema = z.union([
  z.object({ method: z.literal('item/agentMessage/delta') }),
  z.object({
    method: z.literal('item/completed'),
    params: z.object({ item: z.object({ type: z.enum(['plan', 'agentMessage']) }) })
  })
])

interface OpenThread {
  connection: RuntimeConnection
  threadId: string
  /** The provider lost its session, so the prompt must repeat the retained history. */
  restoredFromHistory: boolean
}

/** Owns one Conversation record and the agent Turns that extend it. */
export class RuntimeConversation {
  readonly id: string
  readonly projectId: string | null
  private readonly record: ConversationRecord
  private readonly emit: ChangeListener
  /** The latest Turn that this session started. It stays readable after it finishes. */
  private turn?: ActiveTurn
  private process?: AgentRuntimeProcess
  private unsubscribe?: () => void
  private changeQueue: Promise<void> = Promise.resolve()
  private pendingProcessStop?: Promise<void>
  private readonly runPermissions = new Set<string>()
  private permissionRunId?: string

  constructor(
    projectId: string | null,
    emit: ChangeListener,
    saved?: ConversationRecord,
    initialTarget: ConversationModelTarget | null = null
  ) {
    this.record = saved ?? {
      id: randomUUID(),
      projectId,
      title: 'New Conversation',
      titleIsCustom: false,
      turns: [],
      selectedTurnId: null,
      status: 'idle',
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      provider: { threadId: null, turnId: null },
      target: initialTarget,
      workItemId: null,
      purpose: 'general'
    }
    this.id = this.record.id
    this.projectId = this.record.projectId
    this.emit = emit
  }

  get active(): boolean {
    return isConversationTurnActive(this.record.turns.at(-1))
  }

  get finalAssistantText(): string {
    return this.turn?.finalAssistantText ?? ''
  }

  whenFinished(): Promise<void> {
    return this.turn?.finished.promise ?? Promise.resolve()
  }

  async setTurnDiff(turnId: string, diff: string): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn)) return
    turn.diff = diff
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  projection(): Conversation {
    return {
      ...this.record,
      turns: this.record.turns.map((turn) => ({
        ...turn,
        messages: turn.messages.map((message) => ({ ...message })),
        activities: turn.activities.map((activity) => ({ ...activity })),
        prompt: turn.messages.find(({ role }) => role === 'user')?.content ?? '',
        assistantText: turn.messages
          .filter(({ role }) => role === 'assistant')
          .map(({ content }) => content)
          .join('')
      }))
    }
  }

  async send(request: TurnRequest): Promise<void> {
    if (this.active) throw new UserFacingError('A Conversation Turn is already active.')
    await this.turn?.finishing?.catch(() => undefined)
    await this.pendingProcessStop
    this.pendingProcessStop = undefined
    const turn = this.beginTurn(request)
    const startup = new AbortController()
    turn.startup = startup

    try {
      const attachments = await this.prepareAttachments(turn, request)
      await this.changed()
      const thread = await this.openThread(request, startup.signal)
      await request.validateMethod?.()
      await this.startTurn(turn, request, thread, attachments, startup.signal)
    } catch (error) {
      turn.ready.resolve()
      if (turn.stop) await this.finishStop(turn)
      else await this.finish('failed', error)
      throw error
    } finally {
      turn.startup = undefined
    }
  }

  async rename(title: string): Promise<void> {
    this.record.title = title
    this.record.titleIsCustom = true
    this.touch()
    await this.changed()
  }

  async selectTarget(target: ConversationModelTarget): Promise<void> {
    if (this.active) throw new UserFacingError('Model Target cannot change during an active Turn.')
    if (this.record.target?.providerId !== target.providerId)
      this.record.provider = { threadId: null, turnId: null }
    this.record.target = target
    this.touch()
    await this.changed()
  }

  async stop(error?: unknown): Promise<void> {
    const turn = this.turn
    if (!turn || !this.active) return
    turn.stop = { error }
    turn.startup?.abort()
    try {
      await Promise.race([turn.ready.promise, turn.finished.promise])
      if (!this.process || !this.record.provider.threadId || !this.record.provider.turnId) {
        await this.finishStop(turn)
        return
      }
      await this.process.request(
        'turn/interrupt',
        { threadId: this.record.provider.threadId, turnId: this.record.provider.turnId },
        emptyResultSchema,
        5000
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        turn.finished.promise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 5000)
        })
      ])
      if (timer) clearTimeout(timer)
      if (this.active) {
        await this.process.stop()
        await this.finishStop(turn)
      }
    } catch {
      await this.process?.stop()
      await this.finishStop(turn)
    }
  }

  async respondToElicitation(
    activityId: string,
    response: { action: 'decline' } | { action: 'accept'; content: Record<string, unknown> }
  ): Promise<void> {
    const pending = this.turn?.pendingElicitations.get(activityId)
    const activity = this.turn?.record.activities.find(({ id }) => id === activityId)
    if (!pending || !activity || !this.process || !this.active)
      throw new UserFacingError('Elicitation is no longer active.')
    if (response.action === 'accept' && !matchesSchema(response.content, pending.schema))
      throw new UserFacingError('Elicitation response is invalid.')
    if (response.action === 'accept')
      this.process.acceptElicitation(pending.requestId, response.content)
    else this.process.declineElicitation(pending.requestId)
    this.turn?.pendingElicitations.delete(activityId)
    activity.status = response.action === 'accept' ? 'completed' : 'declined'
    activity.updatedAt = new Date().toISOString()
    this.touch()
    await this.changed()
  }

  async respondToPermission(activityId: string, decision: PermissionDecision): Promise<void> {
    const pending = this.turn?.pendingPermissions.get(activityId)
    const activity = this.turn?.record.activities.find(({ id }) => id === activityId)
    if (!pending || !activity || activity.status !== 'pending' || !this.process || !this.active)
      throw new UserFacingError('Permission request is no longer active.')
    if (decision === 'allowForRun' && !this.permissionRunId)
      throw new UserFacingError('Permission request is no longer active.')
    if (decision === 'deny') this.process.decline(pending.requestId)
    else this.process.approve(pending.requestId)
    if (decision === 'allowForRun') this.runPermissions.add(pending.key)
    this.turn?.pendingPermissions.delete(activityId)
    activity.status = decision === 'deny' ? 'declined' : 'completed'
    activity.title = `${activity.title} · ${decision === 'deny' ? 'Denied' : decision === 'allowForRun' ? 'Allowed for Run' : 'Allowed once'}`
    activity.updatedAt = new Date().toISOString()
    this.touch()
    await this.changed()
  }

  processStopped(): Promise<void> {
    // Another runtime's process stopping leaves Turns on a still-running runtime untouched.
    if (!this.active || this.process?.running) return Promise.resolve()
    this.pendingProcessStop ??= this.finish('interrupted').catch(() => {})
    return this.pendingProcessStop
  }

  async flush(): Promise<void> {
    await this.pendingProcessStop
    await this.turn?.finishing?.catch(() => undefined)
    await this.changeQueue
  }

  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.process = undefined
  }

  /** Adds the Turn to the record and makes it the current one. */
  private beginTurn(request: TurnRequest): ActiveTurn {
    const { run } = request
    const turn = new ActiveTurn(request)
    this.turn = turn
    this.record.turns.push(turn.record)
    if (this.record.turns.length === 1 && !this.record.titleIsCustom)
      this.record.title = conversationTitleFromPrompt(request.prompt)
    this.record.selectedTurnId = turn.record.id
    this.record.status = 'starting'
    this.record.error = null
    this.record.provider.turnId = null
    if (request.newAttempt || (run && this.record.turns.at(-2)?.runId !== run.id))
      this.record.provider.threadId = null
    if (this.permissionRunId !== run?.id) this.runPermissions.clear()
    this.permissionRunId = run?.id
    this.touch(turn.record.createdAt)
    return turn
  }

  /** Checks and saves attachments. Images are sent inline and other files by their path. */
  private async prepareAttachments(
    turn: ActiveTurn,
    { attachments, attachmentPolicy = getAttachmentPolicy(), saveAttachments }: TurnRequest
  ): Promise<{ inputs: TurnInput[]; paths: string[] }> {
    const inputs: TurnInput[] = []
    const paths: string[] = []
    if (!attachments?.length) return { inputs, paths }
    const issue = attachmentsIssue(
      attachments.map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      attachmentPolicy
    )
    if (issue) throw new UserFacingError(issue)
    await saveAttachments?.(turn.record.id, attachments)
    turn.attachmentDirectory = await mkdtemp(join(tmpdir(), 'cubit-attachment-'))
    for (const [index, { name, mimeType, data }] of attachments.entries()) {
      if (mimeType.startsWith('image/')) {
        inputs.push({ type: 'image', url: `data:${mimeType};base64,${data}` })
        continue
      }
      const path = join(turn.attachmentDirectory, `${index}-${basename(name)}`)
      await writeFile(path, Buffer.from(data, 'base64'))
      paths.push(path)
    }
    return { inputs, paths }
  }

  /** Resumes the provider thread, or starts a new one if there is none or it was lost. */
  private async openThread(request: TurnRequest, signal: AbortSignal): Promise<OpenThread> {
    let restoredFromHistory = false
    for (let attempt = 0; ; attempt++) {
      try {
        const connection = await request.connect(request.run?.target ?? this.record.target, signal)
        this.attachProcess(connection.process)
        const { threadId } = this.record.provider
        const { thread } = await connection.process.request(
          threadId ? 'thread/resume' : 'thread/start',
          {
            cwd: request.cwd,
            sandbox: request.permission === 'restricted' ? 'read-only' : 'workspace-write',
            approvalPolicy: approvalPolicy(request.permission),
            serviceName: 'cubit',
            developerInstructions: [request.developerInstructions, cubitMethodInstructions]
              .filter(Boolean)
              .join('\n\n'),
            ...(connection.model ? { model: connection.model } : {}),
            ...(connection.modelProvider ? { modelProvider: connection.modelProvider } : {}),
            ...(threadId ? { threadId } : {})
          },
          threadStartSchema,
          15000,
          signal
        )
        this.record.provider.threadId = thread.id
        await this.changed()
        return { connection, threadId: thread.id, restoredFromHistory }
      } catch (error) {
        await this.pendingProcessStop
        if (attempt > 0 || !this.active || signal.aborted) throw error
        if (this.record.provider.threadId) {
          this.record.provider.threadId = null
          restoredFromHistory = true
        }
      }
    }
  }

  private async startTurn(
    turn: ActiveTurn,
    request: TurnRequest,
    { connection, threadId, restoredFromHistory }: OpenThread,
    attachments: { inputs: TurnInput[]; paths: string[] },
    signal: AbortSignal
  ): Promise<void> {
    const current = request.prompt + executionInputContext(turn.record.executionInput)
    const prompt = restoredFromHistory
      ? promptWithHistory(this.record.turns.slice(0, -1), current)
      : current
    const skills = request.method ? methodInputs(request.method) : (request.skills ?? [])
    const input: TurnInput[] = [
      ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
      {
        type: 'text',
        text: attachments.paths.length
          ? `${prompt}\n\nAttached files:\n${attachments.paths.join('\n')}`
          : prompt
      },
      ...attachments.inputs
    ]
    const started = await connection.process.request(
      'turn/start',
      {
        threadId,
        approvalPolicy: approvalPolicy(request.permission),
        sandboxPolicy:
          request.permission === 'restricted'
            ? { type: 'readOnly', networkAccess: false }
            : {
                type: 'workspaceWrite',
                writableRoots: [request.cwd],
                networkAccess: false,
                excludeTmpdirEnvVar: true,
                excludeSlashTmp: true
              },
        input,
        ...(connection.model ? { model: connection.model } : {}),
        ...(connection.effort ? { effort: connection.effort } : {})
      },
      turnStartSchema,
      15000,
      signal
    )
    this.record.provider.turnId = started.turn.id
    if (turn.record.method) turn.record.method.dispatched = skills.map(({ id }) => id)
    await this.changed()
    turn.ready.resolve()
    if (started.turn.status !== 'inProgress')
      await this.finish(
        started.turn.status,
        started.turn.status === 'failed' ? 'Agent Runtime Turn failed.' : null
      )
    else if (turn.record.status === 'starting') {
      turn.record.status = 'active'
      this.record.status = 'active'
      this.touch()
      await this.changed()
    }
  }

  private attachProcess(process: AgentRuntimeProcess): void {
    if (this.process === process) return
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  private receive(value: unknown): boolean {
    const parsed = runtimeMessageSchema.safeParse(value)
    if (!parsed.success) {
      // Losing part of the answer would leave a Turn that looks complete but is not.
      if (isAgentOutput(value)) throw parsed.error
      return false
    }
    const message = parsed.data
    if (message.params.threadId !== this.record.provider.threadId) return false
    // A request must always be answered, even when it is not for the current Turn.
    if (message.method === 'mcpServer/elicitation/request') {
      this.answerElicitation(message)
      return true
    }
    if ('id' in message && message.params.turnId !== this.record.provider.turnId) {
      this.process?.decline(message.id)
      return true
    }
    const turn = this.acceptTurn(
      message.method === 'turn/completed' ? message.params.turn.id : message.params.turnId
    )
    if (!turn) return false
    switch (message.method) {
      case 'item/agentMessage/delta':
        this.writeAssistantText(turn, message.params.itemId, message.params.delta, true)
        break
      case 'turn/completed':
        this.completeTurn(turn, message.params.turn.status)
        break
      case 'item/started':
      case 'item/completed':
        this.receiveItem(turn, message.params.item, message.method === 'item/completed')
        break
      case 'item/commandExecution/outputDelta':
      case 'item/mcpToolCall/progress':
      case 'item/reasoning/summaryTextDelta':
        turn.appendActivity(message)
        this.saveProgress()
        break
      case 'error':
        turn.addActivity({
          type: 'failure',
          status: message.params.willRetry ? 'inProgress' : 'failed',
          title: message.params.willRetry ? 'Runtime retry' : 'Runtime failure',
          detail: message.params.error.message
        })
        this.saveProgress()
        break
      default:
        this.answerApproval(turn, message)
    }
    return true
  }

  /** Shows a form that an external tool asks the user to fill in, and declines any other kind. */
  private answerElicitation({ id, params: { turnId, request } }: ElicitationRequest): void {
    const turn = turnId ? this.acceptTurn(turnId) : this.active && this.turn
    if (!turn) {
      this.process?.declineElicitation(id)
      return
    }
    const permitted =
      request.mode === 'form' && request.meta?.codex_approval_kind !== 'mcp_tool_call'
    const activity = turn.addActivity({
      providerItemId: String(id),
      type: 'userInput',
      status: permitted ? 'pending' : 'declined',
      title: permitted ? 'External tool input requested' : 'External tool elicitation declined',
      detail: request.message
    })
    if (permitted)
      turn.pendingElicitations.set(activity.id, { requestId: id, schema: request.requestedSchema })
    else this.process?.declineElicitation(id)
    this.saveProgress()
  }

  private receiveItem(turn: ActiveTurn, item: RuntimeItem, completed: boolean): void {
    if (item.type === 'agentMessage') {
      turn.noteMessagePhase(item, completed)
      if (completed) this.writeAssistantText(turn, item.id, item.text)
      return
    }
    if (item.type === 'plan') {
      if (!completed || !this.expectsPlan(turn)) return
      turn.recordPlan(item.text)
    } else if (item.type === 'webSearch') {
      if (!completed || !item.results || !mergeCitations(turn.record, item.results)) return
    } else turn.recordItem(item, completed)
    this.saveProgress()
  }

  private completeTurn(turn: ActiveTurn, status: FinishedTurnStatus | 'inProgress'): void {
    if (status === 'inProgress') return
    const finished =
      turn.stop?.error !== undefined
        ? this.finishStop(turn)
        : this.finish(status, status === 'failed' ? 'Agent Runtime Turn failed.' : null)
    void finished.catch(() => {})
  }

  /** Only a planning Turn of a Work Item produces an Implementation Plan. */
  private expectsPlan({ record }: ActiveTurn): boolean {
    return !!this.record.workItemId && !record.runId
  }

  /** Approves or declines a request by the permission of the Turn, or asks the user. */
  private answerApproval(turn: ActiveTurn, message: ApprovalRequest): void {
    const decision = this.decideApproval(turn, message)
    const userInput = message.method === 'item/tool/requestUserInput'
    const activity = turn.addActivity({
      providerItemId: String(message.id),
      type: userInput ? 'userInput' : 'permission',
      status: approvalStatuses[decision],
      title: userInput
        ? 'External tool request declined'
        : decision === 'remembered'
          ? 'Permission requested · Allowed for Run'
          : 'Permission requested',
      detail: message.params.reason ?? stringifyDetail(message.params)
    })
    if (decision === 'ask')
      turn.pendingPermissions.set(activity.id, {
        requestId: message.id,
        key: permissionKey(message)
      })
    else if (decision === 'decline') this.process?.decline(message.id)
    else this.process?.approve(message.id)
    this.saveProgress()
  }

  private decideApproval(turn: ActiveTurn, message: ApprovalRequest): ApprovalDecision {
    const mode = turn.permission
    const command = message.method === 'item/commandExecution/requestApproval'
    const fileChange = message.method === 'item/fileChange/requestApproval'
    if (mode === 'restricted' || (!command && !fileChange)) return 'decline'
    if (this.runPermissions.has(permissionKey(message))) return 'remembered'
    if (mode === 'alwaysAsk') return 'ask'
    return fileChange || mode === 'allowAll' || staysInWorkspace(turn.directory, message)
      ? 'approve'
      : 'ask'
  }

  async restoreSearchResults(turnId: string, results: unknown[]): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn) || !mergeCitations(turn, results)) return
    await this.changed()
  }

  private writeAssistantText(turn: ActiveTurn, itemId: string, text: string, append = false): void {
    if (turn.outputLimitExceeded) return
    if (turn.writeAssistantText(itemId, text, append)) this.saveProgress()
    else void this.stop('Assistant output exceeded the maximum length.').catch(() => {})
  }

  private finish(status: FinishedTurnStatus, error?: unknown): Promise<void> {
    if (!this.turn || !this.active) return this.turn?.finishing ?? Promise.resolve()
    return (this.turn.finishing ??= this.finishTurn(this.turn, status, error))
  }

  private async finishTurn(
    turn: ActiveTurn,
    reported: FinishedTurnStatus,
    reportedError: unknown
  ): Promise<void> {
    try {
      this.closePendingActivity(turn, reported)
      await this.changeQueue
      const planError =
        reported === 'completed' && this.expectsPlan(turn) ? turn.resolvePlan() : undefined
      const status = planError ? 'failed' : reported
      const error = status === 'failed' ? turnError(planError ?? reportedError) : null
      turn.record.status = status
      turn.record.error = error
      this.record.status = status
      this.record.error = error
      if (turn.attachmentDirectory)
        await rm(turn.attachmentDirectory, { recursive: true, force: true })
      this.touch()
      await this.changed()
    } finally {
      turn.finished.resolve()
    }
  }

  private finishStop({ stop }: ActiveTurn): Promise<void> {
    return this.finish(stop?.error === undefined ? 'interrupted' : 'failed', stop?.error)
  }

  /** Declines what still waits for the user and closes work that the Turn left unfinished. */
  private closePendingActivity(turn: ActiveTurn, status: FinishedTurnStatus): void {
    for (const { requestId } of turn.pendingElicitations.values())
      this.process?.declineElicitation(requestId)
    turn.pendingElicitations.clear()
    for (const { requestId } of turn.pendingPermissions.values()) this.process?.decline(requestId)
    turn.pendingPermissions.clear()
    turn.closeActivities(status)
  }

  private saveProgress(): void {
    this.touch()
    this.changedInBackground()
  }

  /** Saves progress without waiting. A Turn whose progress cannot be saved is stopped. */
  private changedInBackground(): void {
    void this.changed().catch((error: unknown) => {
      if (this.active) void this.stop(error).catch(() => {})
    })
  }

  private async changed(): Promise<void> {
    const projection = this.projection()
    const change = this.changeQueue.then(() => this.emit(projection))
    this.changeQueue = change.catch(() => undefined)
    await change
  }

  private touch(at = new Date().toISOString()): void {
    this.record.updatedAt = at
    const turn = this.record.turns.at(-1)
    if (turn) turn.updatedAt = at
  }

  /** The current Turn if a message with this provider Turn id belongs to it. */
  private acceptTurn(turnId: string): ActiveTurn | undefined {
    if (!this.active || (this.record.provider.turnId && this.record.provider.turnId !== turnId))
      return undefined
    this.record.provider.turnId = turnId
    return this.turn
  }
}

function matchesSchema(
  content: Record<string, unknown>,
  schema?: ElicitationRequestedSchema
): boolean {
  if (!schema) return Object.keys(content).length === 0
  if (schema.required?.some((key) => !(key in content))) return false
  return Object.entries(content).every(([key, value]) => {
    const property = schema.properties?.[key]
    if (!property || value === null) return false
    if (property.enum && !property.enum.includes(value as string | number | boolean)) return false
    return property.type === 'integer' ? Number.isInteger(value) : typeof value === property.type
  })
}

/** Providers report failures as text; anything thrown is shown only if written for the user. */
function turnError(error: unknown): string {
  return typeof error === 'string'
    ? error.slice(0, 300)
    : userMessage(error, 'Conversation Turn failed.')
}

function approvalPolicy(permission: ConversationPermission): 'never' | 'on-request' {
  return permission === 'restricted' || permission === 'allowAll' ? 'never' : 'on-request'
}

/** What `allowForRun` remembers about a request. */
function permissionKey({ method, params }: ApprovalRequest): string {
  // A file change names no path, so allowing it for the Run covers every change in the workspace.
  return method === 'item/fileChange/requestApproval'
    ? 'fileChange'
    : JSON.stringify([params.cwd, params.commandActions])
}

/** Whether a message that could not be parsed carries part of the agent's answer. */
function isAgentOutput(value: unknown): boolean {
  return agentOutputSchema.safeParse(value).success
}

function promptWithHistory(turns: ConversationTurnRecord[], request: string): string {
  const history = turns
    .map(({ messages }) => messages.map(({ role, content }) => `${role}: ${content}`).join('\n'))
    .join('\n\n')
    .slice(-100_000)
  return `The provider session was lost. Continue using this retained conversation history, preserving existing work.\n\n${history}\n\nCurrent request:\n${request}`
}

/** Whether every action of a command is understood and reads only inside the workspace. */
function staysInWorkspace(
  workspace: string,
  { params: { cwd, commandActions } }: ApprovalRequest
): boolean {
  const directory = resolve(workspace, cwd ?? '')
  return (
    !!commandActions?.length &&
    commandActions.every(
      (action) =>
        action.type !== 'unknown' &&
        isInsideWorkspace(workspace, resolve(directory, action.path ?? ''))
    )
  )
}
