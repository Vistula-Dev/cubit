import { matchSearchContent } from '../../shared/search.ts'
import { summarizeConversation, type ConversationSummary } from '../../shared/conversations.ts'
import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { executionInputContext } from '../../shared/ideas/executionInput.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { runsOnCodex } from '../../shared/providers.ts'
import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import {
  conversationTitleFromPrompt,
  isConversationTurnActive,
  type ConversationActivity,
  type Conversation,
  type ConversationRecord,
  type ConversationTurnRecord,
  type ConversationPermission,
  type ConversationStreamEvent,
  type PermissionDecision
} from '../../shared/conversations.ts'
import { runtimeMessageSchema, type FinishedTurnStatus } from '../providers/runtimeMessages.ts'
import type {
  AgentRuntimeProcess,
  RuntimeApprovalPolicy,
  RuntimeInput,
  StartedTurn
} from '../providers/AgentRuntimeProcess.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { ActiveTurn } from './ActiveTurn.ts'
import { mergeCitations } from './mergeCitations.ts'
import { stringifyDetail } from './describeActivityItem.ts'
import type { TurnRequest } from './TurnRequest.ts'
import { cubitMethodInstructions, requestedSkills } from '../../shared/skillMethods.ts'

type Change = 'activity' | 'checkpoint' | 'both'
type ChangeListener = (conversation: Conversation, change: Change) => Promise<void> | void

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
  private readonly emitStream: (event: ConversationStreamEvent) => void
  /** The latest Turn that this session started. It stays readable after it finishes. */
  private turn?: ActiveTurn
  private process?: AgentRuntimeProcess
  private unsubscribe?: () => void
  private changeQueue: Promise<void> = Promise.resolve()
  private checkpointTimer?: ReturnType<typeof setTimeout>
  private pendingChange?: { kind: Change; done: Promise<void> }
  private activityTimer?: ReturnType<typeof setTimeout>
  private streamTimer?: ReturnType<typeof setTimeout>
  private pendingStream?: ConversationStreamEvent
  private checkpointDirty = false
  private streamRevision = 0
  private pendingProcessStop?: Promise<void>
  private readonly runPermissions = new Set<string>()
  private permissionRunId?: string

  constructor(
    projectId: string | null,
    emit: ChangeListener,
    saved?: ConversationRecord,
    initialTarget: ConversationModelTarget | null = null,
    emitStream: (event: ConversationStreamEvent) => void = () => {}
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
    this.emitStream = emitStream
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

  summary(): ConversationSummary {
    return summarizeConversation(this.record)
  }
  search(query: string, fuzzy: boolean): ReturnType<typeof matchSearchContent> {
    return matchSearchContent(
      this.record.title,
      this.record.turns.flatMap((turn) => turn.messages.map((message) => message.content)),
      query,
      fuzzy
    )
  }
  projection(): Conversation {
    // A snapshot must never include text that a later revision will append again.
    this.flushStream()
    return {
      ...this.record,
      streamRevision: this.streamRevision,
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
      const { threadId, turnId } = this.record.provider
      await this.process.interruptTurn(threadId, turnId)
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        turn.finished.promise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 5000)
        })
      ])
      clearTimeout(timer)
      if (this.active) {
        await this.process.stop()
        await this.finishStop(turn)
      }
    } catch {
      await this.process?.stop()
      await this.finishStop(turn)
    }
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

  /** Whether this Conversation works on Codex, whose process is gone. */
  get lostCodex(): boolean {
    const { target } = this.record
    return (!target || runsOnCodex(target.providerId)) && !this.process?.running
  }

  /** Ends the Turn after the Codex process exited. Turns on other runtimes continue. */
  processStopped(): Promise<void> {
    if (!this.active || !this.lostCodex) return Promise.resolve()
    this.pendingProcessStop ??= this.finish('interrupted').catch(reportUnexpectedError)
    return this.pendingProcessStop
  }

  async flush(): Promise<void> {
    await this.pendingProcessStop
    await this.turn?.finishing?.catch(() => undefined)
    if (this.checkpointDirty || this.activityTimer) await this.changed()
    await this.changeQueue
  }

  dispose(): void {
    clearTimeout(this.activityTimer)
    this.activityTimer = undefined
    clearTimeout(this.streamTimer)
    this.streamTimer = undefined
    this.pendingStream = undefined
    if (this.checkpointTimer) clearTimeout(this.checkpointTimer)
    this.checkpointTimer = undefined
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
  ): Promise<{ inputs: RuntimeInput[]; paths: string[] }> {
    const inputs: RuntimeInput[] = []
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
        const thread = await connection.process.openThread(
          {
            cwd: request.cwd,
            sandbox: request.permission === 'restricted' ? 'read-only' : 'workspace-write',
            approvalPolicy: approvalPolicy(request.permission),
            developerInstructions: [request.developerInstructions, cubitMethodInstructions]
              .filter(Boolean)
              .join('\n\n'),
            ...(connection.model ? { model: connection.model } : {}),
            ...(connection.modelProvider ? { modelProvider: connection.modelProvider } : {}),
            ...(threadId ? { threadId } : { singleTurn: request.singleTurn })
          },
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
    attachments: { inputs: RuntimeInput[]; paths: string[] },
    signal: AbortSignal
  ): Promise<void> {
    const current = request.prompt + executionInputContext(turn.record.executionInput)
    const prompt = restoredFromHistory
      ? promptWithHistory(this.record.turns.slice(0, -1), current)
      : current
    const skills = request.method ? requestedSkills(request.method) : (request.skills ?? [])
    const input: RuntimeInput[] = [
      ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
      {
        type: 'text',
        text: attachments.paths.length
          ? `${prompt}\n\nAttached files:\n${attachments.paths.join('\n')}`
          : prompt
      },
      ...attachments.inputs
    ]
    const started = await connection.process.startTurn(
      {
        threadId,
        cwd: request.cwd,
        approvalPolicy: approvalPolicy(request.permission),
        sandbox: request.permission === 'restricted' ? 'read-only' : 'workspace-write',
        input,
        ...(connection.model ? { model: connection.model } : {}),
        ...(connection.effort ? { effort: connection.effort } : {})
      },
      signal
    )
    this.record.provider.turnId = started.id
    if (turn.record.method) turn.record.method.dispatched = skills.map(({ id }) => id)
    if (started.status === 'inProgress' && turn.record.status === 'starting') {
      turn.record.status = 'active'
      this.record.status = 'active'
      this.touch()
    }
    await this.changed()
    turn.ready.resolve()
    if (started.status !== 'inProgress')
      await this.finish(
        started.status,
        started.status === 'failed' ? turnFailure(started.error) : null
      )
  }

  private attachProcess(process: AgentRuntimeProcess): void {
    if (this.process === process) return
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  private receive(value: unknown): boolean {
    if (typeof value === 'object' && value && 'params' in value) {
      const { params } = value
      if (
        typeof params === 'object' &&
        params &&
        'threadId' in params &&
        params.threadId !== this.record.provider.threadId
      )
        return false
    }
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
      this.declineElicitation(message)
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
        this.completeTurn(turn, message.params.turn)
        break
      case 'item/started':
      case 'item/completed':
        this.receiveItem(turn, message.params.item, message.method === 'item/completed')
        break
      case 'item/commandExecution/outputDelta':
      case 'item/mcpToolCall/progress':
      case 'item/reasoning/summaryTextDelta':
        if (turn.appendActivity(message)) this.scheduleActivity()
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

  /** Declines an external tool that asks the user for input, which Cubit does not support. */
  private declineElicitation({ id, params: { turnId, message } }: ElicitationRequest): void {
    const turn = turnId ? this.acceptTurn(turnId) : this.active && this.turn
    this.process?.declineElicitation(id)
    if (!turn) return
    turn.addActivity({
      providerItemId: String(id),
      type: 'userInput',
      status: 'declined',
      title: 'External tool input declined',
      detail: message
    })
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
    this.scheduleActivity()
  }

  private completeTurn(
    turn: ActiveTurn,
    { status, error }: Pick<StartedTurn, 'status' | 'error'>
  ): void {
    if (status === 'inProgress') return
    const finished =
      turn.stop?.error !== undefined
        ? this.finishStop(turn)
        : this.finish(status, status === 'failed' ? turnFailure(error) : null)
    void finished.catch(reportUnexpectedError)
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
        key: permissionKey(turn, message)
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
    if (this.runPermissions.has(permissionKey(turn, message))) return 'remembered'
    if (mode === 'alwaysAsk') return 'ask'
    const safe = fileChange
      ? turn.changesWorkspaceOnly(message.params)
      : staysInWorkspace(turn.directory, message)
    return mode === 'allowAll' || safe ? 'approve' : 'ask'
  }

  async restoreSearchResults(turnId: string, results: unknown[]): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn) || !mergeCitations(turn, results)) return
    await this.changed()
  }

  private writeAssistantText(turn: ActiveTurn, itemId: string, text: string, append = false): void {
    if (turn.outputLimitExceeded) return
    const firstMessage = !turn.hasAssistantMessage
    const update = turn.writeAssistantText(itemId, text, append)
    if (!update) {
      void this.stop('Assistant output exceeded the maximum length.').catch(() => {})
      return
    }
    // Announce the first assistant message so a mounted Turn can show the stream.
    if (firstMessage) this.scheduleActivity()
    else {
      this.touch()
      this.checkpoint()
    }
    if (update.append && this.pendingStream) {
      this.pendingStream.text += update.text
      return
    }
    this.flushStream()
    const event = {
      conversationId: this.id,
      turnId: turn.record.id,
      revision: ++this.streamRevision,
      ...update
    }
    if (!update.append) return this.emitStream(event)
    this.pendingStream = event
    this.streamTimer = setTimeout(() => this.flushStream(), 24)
    this.streamTimer.unref()
  }

  private flushStream(): void {
    if (!this.pendingStream) return
    clearTimeout(this.streamTimer)
    this.streamTimer = undefined
    const event = this.pendingStream
    this.pendingStream = undefined
    this.emitStream(event)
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
      await turn.ready.promise
      this.flushStream()
      this.closePendingActivity(turn, reported)
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.process = undefined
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
    void this.changed().catch((error: unknown) => this.stopOnSaveError(error))
  }

  private stopOnSaveError(error: unknown): void {
    if (this.active) void this.stop(error).catch(() => {})
  }

  /** Keep at most one waiting write behind the one in progress. Snapshot only when it runs. */
  private changed(kind: Change = 'both'): Promise<void> {
    if (kind !== 'activity') {
      clearTimeout(this.checkpointTimer)
      this.checkpointTimer = undefined
      this.checkpointDirty = false
    }
    if (kind !== 'checkpoint') {
      clearTimeout(this.activityTimer)
      this.activityTimer = undefined
    }
    if (this.pendingChange) {
      if (this.pendingChange.kind !== kind) this.pendingChange.kind = 'both'
      return this.pendingChange.done
    }
    const done = this.changeQueue.then(() => {
      const change = this.pendingChange!
      this.pendingChange = undefined
      return this.emit(this.projection(), change.kind)
    })
    this.pendingChange = { kind, done }
    this.changeQueue = done.catch(() => undefined)
    return done
  }

  private scheduleActivity(): void {
    this.touch()
    this.checkpoint()
    if (this.activityTimer) return
    this.activityTimer = setTimeout(() => {
      void this.changed('activity').catch((error: unknown) => this.stopOnSaveError(error))
    }, 200)
    this.activityTimer.unref()
  }

  private checkpoint(): void {
    this.checkpointDirty = true
    if (this.checkpointTimer) return
    this.checkpointTimer = setTimeout(() => {
      void this.changed('checkpoint').catch((error: unknown) => this.stopOnSaveError(error))
    }, 1000)
    this.checkpointTimer.unref()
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

function turnFailure(error: StartedTurn['error']): string {
  return error?.message || 'Agent Runtime Turn failed.'
}

/** Providers report failures as text; anything thrown is shown only if written for the user. */
function turnError(error: unknown): string {
  return typeof error === 'string'
    ? error.slice(0, 300)
    : userMessage(error, 'Conversation Turn failed.')
}

/** When Codex asks. With `on-request` it changes files in the workspace without asking. */
function approvalPolicy(permission: ConversationPermission): RuntimeApprovalPolicy {
  if (permission === 'alwaysAsk') return 'untrusted'
  return permission === 'allowSafe' ? 'on-request' : 'never'
}

/** What `allowForRun` remembers about a request. */
function permissionKey(turn: ActiveTurn, { method, params }: ApprovalRequest): string {
  if (method !== 'item/fileChange/requestApproval')
    return JSON.stringify([params.cwd, params.commandActions])
  // Allowing a change in the workspace covers every later one there, but never one outside it.
  return turn.changesWorkspaceOnly(params) ? 'fileChange' : `fileChange:${params.itemId}`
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
