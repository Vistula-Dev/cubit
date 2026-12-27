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
import {
  compactionUpdatedSchema,
  type ThreadContext,
  type ThreadContextRequest
} from '../providers/threadContext.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import { ActiveTurn, type PreparedTurnDispatch } from './ActiveTurn.ts'
import {
  buildCapacitySnapshot,
  classifyTurnError,
  ContinuationRequiredError,
  createContinuationRequirement,
  estimatePendingBudget,
  evaluatePreDispatchPolicy,
  isContinuationRequiredError,
  unknownThreadContext,
  type ContextBudgetEstimate,
  type ContinuationReason,
  type ContinuationRequirement,
  type PreDispatchDecision,
  type TurnFailureKind
} from './CompactionPolicy.ts'
import { mergeCitations } from './mergeCitations.ts'
import { stringifyDetail } from './describeActivityItem.ts'
import { SessionCompactionCoordinator } from './SessionCompactionCoordinator.ts'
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
  /** Whether the runtime thread already holds prior history that compaction can shrink. */
  hasExistingSession: boolean
  context: ThreadContext
  waitedForNativeCompaction: boolean
  sessionEpoch: number
}

export interface RuntimeConversationOptions {
  /** Maximum time to wait for an observed native compaction before assuming a missed event. */
  compactionWaitTimeoutMs?: number
  /** Maximum bounded recovery retries after a clean pre-execution context overflow. */
  maxRecoveryAttempts?: number
}

interface BackgroundCompactionWatcher {
  process: AgentRuntimeProcess
  threadId: string
  unsubscribe: () => void
}

/** Owns one Conversation record and the agent Turns that extend it. */
export class RuntimeConversation {
  readonly id: string
  readonly projectId: string | null
  private readonly record: ConversationRecord
  private readonly emit: ChangeListener
  private readonly emitStream: (event: ConversationStreamEvent) => void
  private readonly coordinator: SessionCompactionCoordinator
  private readonly maxRecoveryAttempts: number
  /** The latest Turn that this session started. It stays readable after it finishes. */
  private turn?: ActiveTurn
  private process?: AgentRuntimeProcess
  private unsubscribe?: () => void
  private compactionWatcher?: BackgroundCompactionWatcher
  private sending = false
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
    emitStream: (event: ConversationStreamEvent) => void = () => {},
    newId: string = randomUUID(),
    options: RuntimeConversationOptions = {}
  ) {
    this.record = saved ?? {
      id: newId,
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
    this.coordinator = new SessionCompactionCoordinator(options.compactionWaitTimeoutMs)
    this.maxRecoveryAttempts = options.maxRecoveryAttempts ?? 1
  }

  get active(): boolean {
    return isConversationTurnActive(this.record.turns.at(-1))
  }

  get finalAssistantText(): string {
    return this.turn?.finalAssistantText ?? ''
  }

  /** Typed continuation requirement for the latest Turn when native relief could not work. */
  get continuationRequirement(): ContinuationRequirement | null {
    return this.turn?.continuationRequirement ?? null
  }

  /** Classified failure kind for the latest Turn, if it failed. */
  get lastFailureKind(): TurnFailureKind | null {
    return this.turn?.lastFailureKind ?? null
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
    if (this.active || this.sending)
      throw new UserFacingError('A Conversation Turn is already active.')
    this.sending = true
    try {
      await this.turn?.finishing?.catch(() => undefined)
      await this.pendingProcessStop
      this.pendingProcessStop = undefined
      const turn = this.beginTurn(request)
      const startup = new AbortController()
      turn.startup = startup
      const expectedTarget = cloneTarget(request.run?.target ?? this.record.target)

      try {
        const attachments = await this.prepareAttachments(turn, request)
        await this.changed()
        const thread = await this.openThread(turn, request, expectedTarget, startup.signal)
        await request.validateMethod?.()
        this.assertNotCancelled(turn, startup.signal)
        await this.startTurn(turn, request, thread, expectedTarget, attachments, startup.signal)
      } catch (error) {
        turn.ready.resolve()
        if (turn.stop) await this.finishStop(turn)
        else {
          turn.lastFailureKind ??= classifyTurnError(error)
          await this.finish('failed', error)
        }
        throw error
      } finally {
        turn.startup = undefined
      }
    } finally {
      this.sending = false
    }
  }

  async rename(title: string): Promise<void> {
    this.record.title = title
    this.record.titleIsCustom = true
    this.touch()
    await this.changed()
  }

  async selectTarget(target: ConversationModelTarget): Promise<void> {
    if (this.active || this.sending)
      throw new UserFacingError('Model Target cannot change during an active Turn.')
    if (this.record.target?.providerId !== target.providerId) {
      this.record.provider = { threadId: null, turnId: null }
      this.resetCompactionTracking()
    } else if (!sameModelTarget(this.record.target, target)) {
      this.coordinator.invalidatePrepared()
    }
    this.record.target = target
    this.touch()
    await this.changed()
  }

  async stop(error?: unknown): Promise<void> {
    const turn = this.turn
    if (!turn || !this.active) return
    turn.stop = { error }
    turn.startup?.abort()
    turn.recoveryController?.abort()
    try {
      await Promise.race([turn.ready.promise, turn.finished.promise])
      if (turn.recovery) {
        await turn.recovery.catch(() => undefined)
        if (!this.active) return
      }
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
    return (
      (!target || target.providerId === 'codex') &&
      !this.process?.running &&
      !this.compactionWatcher?.process.running
    )
  }

  /** Ends the Turn after the Codex process exited. Turns on other runtimes continue. */
  processStopped(): Promise<void> {
    if (!this.lostCodex) return Promise.resolve()
    this.clearCompactionWatcher()
    this.coordinator.processStopped()
    if (!this.active) return Promise.resolve()
    if (this.turn) {
      this.turn.stop ??= { error: undefined }
      this.turn.startup?.abort()
      this.turn.recoveryController?.abort()
    }
    this.pendingProcessStop ??= this.finish('interrupted').catch(reportUnexpectedError)
    return this.pendingProcessStop
  }

  async flush(): Promise<void> {
    await this.pendingProcessStop
    await this.turn?.recovery?.catch(() => undefined)
    await this.turn?.finishing?.catch(() => undefined)
    if (this.checkpointDirty || this.activityTimer) await this.changed()
    await this.changeQueue
  }

  dispose(): void {
    this.turn?.startup?.abort()
    this.turn?.recoveryController?.abort()
    clearTimeout(this.activityTimer)
    this.activityTimer = undefined
    clearTimeout(this.streamTimer)
    this.streamTimer = undefined
    this.pendingStream = undefined
    if (this.checkpointTimer) clearTimeout(this.checkpointTimer)
    this.checkpointTimer = undefined
    this.clearCompactionWatcher()
    this.coordinator.dispose()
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
    if (request.newAttempt || (run && this.record.turns.at(-2)?.runId !== run.id)) {
      this.record.provider.threadId = null
      this.resetCompactionTracking()
    }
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

  /**
   * Resumes the provider thread, or starts a new one if there is none or it was lost. Also waits
   * for any observed in-progress native compaction and reads the authoritative thread context.
   */
  private async openThread(
    turn: ActiveTurn,
    request: TurnRequest,
    expectedTarget: ConversationModelTarget | null,
    signal: AbortSignal
  ): Promise<OpenThread> {
    let restoredFromHistory = false
    for (let attempt = 0; ; attempt++) {
      try {
        this.assertNotCancelled(turn, signal)
        const connection = await request.connect(request.run?.target ?? this.record.target, signal)
        this.assertNotCancelled(turn, signal)
        this.attachProcess(connection.process)
        const existingThreadId = this.record.provider.threadId
        let waitedForNativeCompaction = false

        if (existingThreadId && this.coordinator.isNativeCompactionInProgress(existingThreadId)) {
          waitedForNativeCompaction = true
          await this.coordinator.waitForNativeCompaction(existingThreadId, signal)
          this.assertDispatchStillValid(
            turn,
            request,
            expectedTarget,
            connection,
            existingThreadId,
            signal
          )
        }

        const preOpenEpoch = this.coordinator.sessionEpoch
        const preOpenCompactionEpoch = this.coordinator.compactionEpoch
        const preOpenContext = existingThreadId
          ? await this.safeReadContext(
              connection.process,
              { threadId: existingThreadId, cwd: request.cwd, model: connection.model },
              signal
            )
          : null
        this.assertNotCancelled(turn, signal)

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
            ...(existingThreadId
              ? { threadId: existingThreadId }
              : { singleTurn: request.singleTurn })
          },
          signal
        )
        this.assertNotCancelled(turn, signal)
        const threadChanged = existingThreadId !== null && thread.id !== existingThreadId
        if (threadChanged) this.coordinator.resetSession()
        this.record.provider.threadId = thread.id
        await this.changed()

        if (this.coordinator.isNativeCompactionInProgress(thread.id)) {
          waitedForNativeCompaction = true
          await this.coordinator.waitForNativeCompaction(thread.id, signal)
          this.assertDispatchStillValid(
            turn,
            request,
            expectedTarget,
            connection,
            thread.id,
            signal
          )
        }

        const sameThread = !restoredFromHistory && !threadChanged && existingThreadId !== null
        const preOpenStillFresh =
          preOpenContext !== null &&
          sameThread &&
          this.coordinator.sessionEpoch === preOpenEpoch &&
          this.coordinator.compactionEpoch === preOpenCompactionEpoch

        const context = preOpenStillFresh
          ? preOpenContext
          : ((await this.safeReadContext(
              connection.process,
              { threadId: thread.id, cwd: request.cwd, model: connection.model },
              signal
            )) ?? unknownThreadContext)

        const hasExistingSession =
          sameThread && (this.record.turns.length > 1 || context.used.status === 'measured')

        return {
          connection,
          threadId: thread.id,
          restoredFromHistory,
          hasExistingSession,
          context,
          waitedForNativeCompaction,
          sessionEpoch: this.coordinator.sessionEpoch
        }
      } catch (error) {
        if (
          attempt > 0 ||
          !this.active ||
          signal.aborted ||
          turn.stop ||
          this.pendingProcessStop ||
          error instanceof DispatchValidationError
        )
          throw error
        if (this.record.provider.threadId) {
          this.record.provider.threadId = null
          this.coordinator.resetSession()
          restoredFromHistory = true
        }
      }
    }
  }

  private async startTurn(
    turn: ActiveTurn,
    request: TurnRequest,
    opened: OpenThread,
    expectedTarget: ConversationModelTarget | null,
    attachments: { inputs: RuntimeInput[]; paths: string[] },
    signal: AbortSignal
  ): Promise<void> {
    const { connection, threadId, restoredFromHistory, hasExistingSession } = opened
    const current = request.prompt + executionInputContext(turn.record.executionInput)
    const prompt = restoredFromHistory
      ? promptWithHistory(this.record.turns.slice(0, -1), current)
      : current
    const skills = request.method ? requestedSkills(request.method) : (request.skills ?? [])
    const attachmentPathListing = attachments.paths.length
      ? `\n\nAttached files:\n${attachments.paths.join('\n')}`
      : ''
    const input: RuntimeInput[] = [
      ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
      {
        type: 'text',
        text: `${prompt}${attachmentPathListing}`
      },
      ...attachments.inputs
    ]

    const computePendingBudget = (existingSession: boolean): ContextBudgetEstimate =>
      estimatePendingBudget({
        pendingInput: prompt,
        instructions: this.coordinator.incrementalInstructions(
          threadId,
          request.developerInstructions,
          existingSession
        ),
        skills,
        attachments: request.attachments ?? [],
        attachmentPathListing
      })

    let context = opened.context
    let pending = computePendingBudget(hasExistingSession)
    let decision = evaluatePreDispatchPolicy({
      context,
      catalogContextTokens: request.contextTokens,
      hasExistingSession,
      pending,
      compactionAlreadyAttempted: turn.compactionAttempts > 0
    })
    let waitedOrCompacted = opened.waitedForNativeCompaction

    if (decision.action === 'compact') {
      waitedOrCompacted = true
      const compacted = await this.compactAndReevaluate(
        turn,
        request,
        connection,
        threadId,
        hasExistingSession,
        computePendingBudget,
        decision.allowDispatchIfUnsupported,
        signal
      )
      context = compacted.context
      pending = compacted.pending
      decision = compacted.decision
    }

    if (decision.action === 'require_continuation') {
      throw this.requireContinuation(
        turn,
        decision.reason,
        threadId,
        connection.model ?? expectedTarget?.modelId ?? null,
        decision.capacity,
        decision.detail
      )
    }

    if (waitedOrCompacted) {
      await request.validateMethod?.()
    }
    this.assertDispatchStillValid(
      turn,
      request,
      expectedTarget,
      connection,
      threadId,
      signal,
      opened.sessionEpoch
    )

    const dispatchState: PreparedTurnDispatch = {
      request,
      connection,
      threadId,
      hasExistingSession,
      expectedTarget,
      sessionEpoch: opened.sessionEpoch,
      input,
      skills,
      context,
      pending,
      computePendingBudget
    }
    turn.dispatchState = dispatchState

    const started = await this.dispatchStartTurn(turn, dispatchState, signal)
    this.record.provider.turnId = started.id
    if (turn.record.method) turn.record.method.dispatched = skills.map(({ id }) => id)
    if (started.status === 'inProgress' && turn.record.status === 'starting') {
      turn.record.status = 'active'
      this.record.status = 'active'
      this.touch()
    }
    await this.changed()
    turn.ready.resolve()
    if (started.status !== 'inProgress') {
      const failure = started.status === 'failed' ? turnFailure(started.error) : null
      if (failure) turn.lastFailureKind ??= classifyTurnError(failure)
      await this.finish(started.status, failure)
    }
  }

  private async dispatchStartTurn(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal
  ): Promise<StartedTurn> {
    const startOnce = async (): Promise<StartedTurn> => {
      const started = await state.connection.process.startTurn(
        {
          threadId: state.threadId,
          cwd: state.request.cwd,
          approvalPolicy: approvalPolicy(state.request.permission),
          sandbox: state.request.permission === 'restricted' ? 'read-only' : 'workspace-write',
          input: state.input,
          ...(state.connection.model ? { model: state.connection.model } : {}),
          ...(state.connection.effort ? { effort: state.connection.effort } : {})
        },
        signal
      )
      this.coordinator.recordSentInstructions(state.threadId, state.request.developerInstructions)
      return started
    }

    try {
      const started = await startOnce()
      if (started.status === 'failed' && !turn.stop && !signal.aborted) {
        const failure = turnFailure(started.error)
        const kind = classifyTurnError(failure)
        turn.lastFailureKind = kind
        if (kind === 'context_overflow') {
          return await this.recoverSynchronousOverflow(turn, state, startOnce, signal)
        }
      }
      return started
    } catch (error) {
      if (signal.aborted || turn.stop) throw error
      const kind = classifyTurnError(error)
      turn.lastFailureKind = kind
      if (kind !== 'context_overflow') throw error
      return await this.recoverSynchronousOverflow(turn, state, startOnce, signal, error)
    }
  }

  private async recoverSynchronousOverflow(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    retryStart: () => Promise<StartedTurn>,
    signal: AbortSignal,
    cause?: unknown
  ): Promise<StartedTurn> {
    const outcome = await this.attemptOverflowCompaction(turn, state, signal)
    if (outcome.status === 'require_continuation') {
      throw this.requireContinuation(
        turn,
        outcome.reason,
        state.threadId,
        state.connection.model ?? state.expectedTarget?.modelId ?? null,
        outcome.capacity,
        outcome.detail,
        cause
      )
    }
    let retried: StartedTurn
    try {
      retried = await retryStart()
    } catch (error) {
      if (signal.aborted || turn.stop) throw error
      const kind = classifyTurnError(error)
      turn.lastFailureKind = kind
      if (kind === 'context_overflow') {
        throw this.requireContinuation(
          turn,
          'repeated_overflow',
          state.threadId,
          state.connection.model ?? state.expectedTarget?.modelId ?? null,
          buildCapacitySnapshot(
            state.context,
            state.pending.totalPendingTokens,
            state.request.contextTokens
          ),
          undefined,
          error
        )
      }
      throw error
    }
    if (retried.status === 'failed') {
      const failure = turnFailure(retried.error)
      const kind = classifyTurnError(failure)
      turn.lastFailureKind = kind
      if (kind === 'context_overflow') {
        throw this.requireContinuation(
          turn,
          'repeated_overflow',
          state.threadId,
          state.connection.model ?? state.expectedTarget?.modelId ?? null,
          buildCapacitySnapshot(
            state.context,
            state.pending.totalPendingTokens,
            state.request.contextTokens
          )
        )
      }
    }
    return retried
  }

  private async compactAndReevaluate(
    turn: ActiveTurn,
    request: TurnRequest,
    connection: RuntimeConnection,
    threadId: string,
    hasExistingSession: boolean,
    computePendingBudget: (existingSession: boolean) => ContextBudgetEstimate,
    allowDispatchIfUnsupported: boolean,
    signal: AbortSignal
  ): Promise<{
    context: ThreadContext
    pending: ContextBudgetEstimate
    decision: PreDispatchDecision
  }> {
    turn.compactionAttempts++
    const outcome = await this.coordinator.runManualCompaction(
      connection.process,
      { threadId, cwd: request.cwd, model: connection.model },
      signal
    )
    this.assertNotCancelled(turn, signal)
    const context =
      (await this.safeReadContext(
        connection.process,
        { threadId, cwd: request.cwd, model: connection.model },
        signal
      )) ?? unknownThreadContext
    this.assertNotCancelled(turn, signal)
    const pending = computePendingBudget(hasExistingSession)
    const capacity = buildCapacitySnapshot(
      context,
      pending.totalPendingTokens,
      request.contextTokens
    )

    if (outcome.status === 'cancelled') {
      return {
        context,
        pending,
        decision: {
          action: 'require_continuation',
          reason: 'native_compaction_cancelled',
          freshSessionEligible: true,
          partiallyExecuted: false,
          message: createContinuationRequirement({
            reason: 'native_compaction_cancelled',
            conversationId: this.id,
            turnId: turn.record.id,
            threadId,
            model: connection.model ?? null,
            capacity
          }).message,
          capacity
        }
      }
    }
    if (outcome.status === 'unsupported') {
      if (allowDispatchIfUnsupported) {
        return { context, pending, decision: { action: 'dispatch', capacity } }
      }
      return {
        context,
        pending,
        decision: {
          action: 'require_continuation',
          reason: 'native_compaction_unsupported',
          freshSessionEligible: true,
          partiallyExecuted: false,
          message: createContinuationRequirement({
            reason: 'native_compaction_unsupported',
            conversationId: this.id,
            turnId: turn.record.id,
            threadId,
            model: connection.model ?? null,
            capacity
          }).message,
          capacity
        }
      }
    }
    if (outcome.status === 'failed') {
      return {
        context,
        pending,
        decision: {
          action: 'require_continuation',
          reason: 'native_compaction_failed',
          freshSessionEligible: true,
          partiallyExecuted: false,
          detail: outcome.message,
          message: createContinuationRequirement({
            reason: 'native_compaction_failed',
            conversationId: this.id,
            turnId: turn.record.id,
            threadId,
            model: connection.model ?? null,
            capacity,
            detail: outcome.message
          }).message,
          capacity
        }
      }
    }

    const decision = evaluatePreDispatchPolicy({
      context,
      catalogContextTokens: request.contextTokens,
      hasExistingSession,
      pending,
      compactionAlreadyAttempted: true
    })
    return { context, pending, decision }
  }

  private async attemptOverflowCompaction(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal
  ): Promise<
    | { status: 'ready' }
    | {
        status: 'require_continuation'
        reason: ContinuationReason
        capacity: ReturnType<typeof buildCapacitySnapshot>
        detail?: string
      }
  > {
    const currentCapacity = buildCapacitySnapshot(
      state.context,
      state.pending.totalPendingTokens,
      state.request.contextTokens
    )
    if (turn.hasExecutionEvidence) {
      return {
        status: 'require_continuation',
        reason: 'partially_executed_turn',
        capacity: currentCapacity
      }
    }
    if (!state.hasExistingSession) {
      return {
        status: 'require_continuation',
        reason: 'oversized_first_request',
        capacity: currentCapacity
      }
    }
    if (turn.recoveryAttempts >= this.maxRecoveryAttempts || turn.compactionAttempts > 0) {
      return {
        status: 'require_continuation',
        reason: 'repeated_overflow',
        capacity: currentCapacity
      }
    }

    if (this.coordinator.isNativeCompactionInProgress(state.threadId)) {
      await this.coordinator.waitForNativeCompaction(state.threadId, signal)
      this.assertNotCancelled(turn, signal)
    }

    if (state.context.compaction.manual === 'unsupported') {
      return {
        status: 'require_continuation',
        reason: 'native_compaction_unsupported',
        capacity: currentCapacity
      }
    }

    turn.recoveryAttempts++
    turn.compactionAttempts++
    const outcome = await this.coordinator.runManualCompaction(
      state.connection.process,
      { threadId: state.threadId, cwd: state.request.cwd, model: state.connection.model },
      signal
    )
    this.assertNotCancelled(turn, signal)

    const refreshedContext =
      (await this.safeReadContext(
        state.connection.process,
        { threadId: state.threadId, cwd: state.request.cwd, model: state.connection.model },
        signal
      )) ?? unknownThreadContext
    this.assertNotCancelled(turn, signal)
    state.context = refreshedContext
    state.pending = state.computePendingBudget(state.hasExistingSession)
    const capacity = buildCapacitySnapshot(
      refreshedContext,
      state.pending.totalPendingTokens,
      state.request.contextTokens
    )

    if (outcome.status === 'unsupported') {
      return { status: 'require_continuation', reason: 'native_compaction_unsupported', capacity }
    }
    if (outcome.status === 'failed') {
      return {
        status: 'require_continuation',
        reason: 'native_compaction_failed',
        capacity,
        detail: outcome.message
      }
    }
    if (outcome.status === 'cancelled') {
      return { status: 'require_continuation', reason: 'native_compaction_cancelled', capacity }
    }

    const postDecision = evaluatePreDispatchPolicy({
      context: refreshedContext,
      catalogContextTokens: state.request.contextTokens,
      hasExistingSession: state.hasExistingSession,
      pending: state.pending,
      compactionAlreadyAttempted: true
    })
    if (postDecision.action === 'require_continuation') {
      return {
        status: 'require_continuation',
        reason: postDecision.reason,
        capacity: postDecision.capacity
      }
    }

    await state.request.validateMethod?.()
    this.assertDispatchStillValid(
      turn,
      state.request,
      state.expectedTarget,
      state.connection,
      state.threadId,
      signal,
      state.sessionEpoch
    )
    return { status: 'ready' }
  }

  private async handleAsyncContextOverflow(turn: ActiveTurn): Promise<void> {
    const controller = new AbortController()
    turn.recoveryController = controller
    const recovery = (async (): Promise<void> => {
      try {
        await turn.ready.promise
        if (turn.stop || controller.signal.aborted) {
          await this.finishStop(turn)
          return
        }
        const state = turn.dispatchState
        if (!state) {
          await this.finish('failed', 'Conversation Turn failed.')
          return
        }
        if (turn.hasExecutionEvidence) {
          const requirement = this.recordContinuation(
            turn,
            'partially_executed_turn',
            state.threadId,
            state.connection.model ?? state.expectedTarget?.modelId ?? null,
            buildCapacitySnapshot(
              state.context,
              state.pending.totalPendingTokens,
              state.request.contextTokens
            )
          )
          await this.finish('failed', requirement.message)
          return
        }

        // Prevent stale notifications from the failed attempt from matching while recovering.
        this.record.provider.turnId = null
        const outcome = await this.attemptOverflowCompaction(turn, state, controller.signal)
        if (turn.stop || controller.signal.aborted) {
          await this.finishStop(turn)
          return
        }
        if (outcome.status === 'require_continuation') {
          const requirement = this.recordContinuation(
            turn,
            outcome.reason,
            state.threadId,
            state.connection.model ?? state.expectedTarget?.modelId ?? null,
            outcome.capacity,
            outcome.detail
          )
          await this.finish('failed', requirement.message)
          return
        }

        const retried = await state.connection.process.startTurn(
          {
            threadId: state.threadId,
            cwd: state.request.cwd,
            approvalPolicy: approvalPolicy(state.request.permission),
            sandbox: state.request.permission === 'restricted' ? 'read-only' : 'workspace-write',
            input: state.input,
            ...(state.connection.model ? { model: state.connection.model } : {}),
            ...(state.connection.effort ? { effort: state.connection.effort } : {})
          },
          controller.signal
        )
        this.coordinator.recordSentInstructions(state.threadId, state.request.developerInstructions)
        this.record.provider.turnId = retried.id
        await this.changed()
        if (retried.status !== 'inProgress') {
          if (retried.status === 'failed') {
            const failure = turnFailure(retried.error)
            const kind = classifyTurnError(failure)
            turn.lastFailureKind = kind
            if (kind === 'context_overflow') {
              const requirement = this.recordContinuation(
                turn,
                'repeated_overflow',
                state.threadId,
                state.connection.model ?? state.expectedTarget?.modelId ?? null,
                buildCapacitySnapshot(
                  state.context,
                  state.pending.totalPendingTokens,
                  state.request.contextTokens
                )
              )
              await this.finish('failed', requirement.message)
              return
            }
            await this.finish('failed', failure)
            return
          }
          await this.finish(retried.status, null)
        }
      } catch (error) {
        if (turn.stop || controller.signal.aborted) {
          await this.finishStop(turn)
          return
        }
        if (isContinuationRequiredError(error)) {
          turn.continuationRequirement = error.requirement
          turn.lastFailureKind = 'context_overflow'
          await this.finish('failed', error.message)
          return
        }
        const kind = classifyTurnError(error)
        turn.lastFailureKind = kind
        if (kind === 'context_overflow' && turn.dispatchState) {
          const state = turn.dispatchState
          const requirement = this.recordContinuation(
            turn,
            'repeated_overflow',
            state.threadId,
            state.connection.model ?? state.expectedTarget?.modelId ?? null,
            buildCapacitySnapshot(
              state.context,
              state.pending.totalPendingTokens,
              state.request.contextTokens
            )
          )
          await this.finish('failed', requirement.message)
          return
        }
        await this.finish('failed', error)
      } finally {
        turn.recoveryController = undefined
        turn.recovery = undefined
      }
    })()
    turn.recovery = recovery
    await recovery
  }

  private recordContinuation(
    turn: ActiveTurn,
    reason: ContinuationReason,
    threadId: string | null,
    model: string | null,
    capacity: ReturnType<typeof buildCapacitySnapshot>,
    detail?: string
  ): ContinuationRequirement {
    const requirement = createContinuationRequirement({
      reason,
      conversationId: this.id,
      turnId: turn.record.id,
      threadId,
      model,
      capacity,
      detail
    })
    turn.continuationRequirement = requirement
    turn.lastFailureKind = 'context_overflow'
    return requirement
  }

  private requireContinuation(
    turn: ActiveTurn,
    reason: ContinuationReason,
    threadId: string | null,
    model: string | null,
    capacity: ReturnType<typeof buildCapacitySnapshot>,
    detail?: string,
    cause?: unknown
  ): ContinuationRequiredError {
    const requirement = this.recordContinuation(turn, reason, threadId, model, capacity, detail)
    return new ContinuationRequiredError(requirement, cause === undefined ? undefined : { cause })
  }

  private async safeReadContext(
    process: AgentRuntimeProcess,
    request: ThreadContextRequest,
    signal: AbortSignal
  ): Promise<ThreadContext | null> {
    if (typeof process.readContext !== 'function') return null
    try {
      return await process.readContext(request, signal)
    } catch (error) {
      if (signal.aborted) throw error
      return null
    }
  }

  private assertNotCancelled(turn: ActiveTurn, signal: AbortSignal): void {
    if (signal.aborted || turn.stop) throw new UserFacingError('Conversation Turn was cancelled.')
  }

  private assertDispatchStillValid(
    turn: ActiveTurn,
    request: TurnRequest,
    expectedTarget: ConversationModelTarget | null,
    connection: RuntimeConnection,
    expectedThreadId: string,
    signal: AbortSignal,
    expectedSessionEpoch?: number
  ): void {
    this.assertNotCancelled(turn, signal)
    if (this.turn !== turn || !this.active)
      throw new DispatchValidationError('Conversation session changed before the Turn could start.')
    if (this.record.provider.threadId !== expectedThreadId)
      throw new DispatchValidationError(
        'Conversation session was replaced before the Turn could start.'
      )
    if (this.process !== connection.process || !connection.process.running)
      throw new DispatchValidationError(
        'Agent Runtime process changed before the Turn could start.'
      )
    if (
      expectedSessionEpoch !== undefined &&
      this.coordinator.sessionEpoch !== expectedSessionEpoch
    )
      throw new DispatchValidationError('Conversation session changed before the Turn could start.')
    if (!sameModelTarget(request.run?.target ?? this.record.target, expectedTarget))
      throw new DispatchValidationError('Model Target changed before the Turn could start.')
    if (turn.permission !== request.permission)
      throw new DispatchValidationError(
        'Conversation permission changed before the Turn could start.'
      )
  }

  private attachProcess(process: AgentRuntimeProcess): void {
    if (this.compactionWatcher) {
      const sameProcess = this.compactionWatcher.process === process
      this.clearCompactionWatcher()
      if (!sameProcess) this.coordinator.resetSession()
    }
    if (this.process === process) return
    if (this.process) this.coordinator.resetSession()
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  private watchBackgroundCompaction(process: AgentRuntimeProcess, threadId: string): void {
    this.clearCompactionWatcher()
    if (!process.running || !this.coordinator.isNativeCompactionInProgress(threadId)) return
    const unsubscribe = process.onMessage((message) => {
      const parsed = compactionUpdatedSchema.safeParse(message)
      if (!parsed.success) return false
      const handled = this.coordinator.observeCompaction(parsed.data, this.record.provider.threadId)
      if (handled && !this.coordinator.isNativeCompactionInProgress(threadId)) {
        this.clearCompactionWatcher()
      }
      return handled
    })
    this.compactionWatcher = { process, threadId, unsubscribe }
  }

  private clearCompactionWatcher(): void {
    if (!this.compactionWatcher) return
    this.compactionWatcher.unsubscribe()
    this.compactionWatcher = undefined
  }

  private resetCompactionTracking(): void {
    this.clearCompactionWatcher()
    this.coordinator.resetSession()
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
    const compactionParsed = compactionUpdatedSchema.safeParse(value)
    if (compactionParsed.success) {
      return this.coordinator.observeCompaction(
        compactionParsed.data,
        this.record.provider.threadId
      )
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
    turn.noteExecution()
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
    turn.noteExecution()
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
    if (turn.stop?.error !== undefined) {
      void this.finishStop(turn).catch(reportUnexpectedError)
      return
    }
    if (status === 'failed') {
      const failure = turnFailure(error)
      const kind = classifyTurnError(failure)
      turn.lastFailureKind = kind
      if (kind === 'context_overflow' && !turn.stop && turn.dispatchState) {
        void this.handleAsyncContextOverflow(turn).catch(reportUnexpectedError)
        return
      }
      void this.finish('failed', failure).catch(reportUnexpectedError)
      return
    }
    void this.finish(status, null).catch(reportUnexpectedError)
  }

  /** Only a planning Turn of a Work Item produces an Implementation Plan. */
  private expectsPlan({ record }: ActiveTurn): boolean {
    return !!this.record.workItemId && !record.runId
  }

  /** Approves or declines a request by the permission of the Turn, or asks the user. */
  private answerApproval(turn: ActiveTurn, message: ApprovalRequest): void {
    turn.noteExecution()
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
      const previousProcess = this.process
      const threadId = this.record.provider.threadId
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.process = undefined
      turn.dispatchState = undefined
      if (previousProcess && threadId && this.coordinator.isNativeCompactionInProgress(threadId)) {
        this.watchBackgroundCompaction(previousProcess, threadId)
      } else {
        this.clearCompactionWatcher()
      }
      await this.changeQueue
      const planError =
        reported === 'completed' && this.expectsPlan(turn) ? turn.resolvePlan() : undefined
      const status = planError ? 'failed' : reported
      const error = status === 'failed' ? turnError(planError ?? reportedError) : null
      if (status === 'failed' && !turn.lastFailureKind) {
        turn.lastFailureKind = classifyTurnError(planError ?? reportedError)
      }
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

class DispatchValidationError extends UserFacingError {}

function cloneTarget(target: ConversationModelTarget | null): ConversationModelTarget | null {
  return target ? { ...target } : null
}

function sameModelTarget(
  left: ConversationModelTarget | null,
  right: ConversationModelTarget | null
): boolean {
  if (!left && !right) return true
  if (!left || !right) return false
  return (
    left.providerId === right.providerId &&
    left.modelId === right.modelId &&
    (left.effort ?? null) === (right.effort ?? null)
  )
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
