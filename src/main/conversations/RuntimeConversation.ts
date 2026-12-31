import { matchSearchContent, type SearchFragment } from '../../shared/search.ts'
import { renderContextChips } from '../../shared/contextChips.ts'
import { getReviewMessage } from '../../shared/workItems/review.ts'
import {
  steeredMessages,
  summarizeConversation,
  type ConversationSummary
} from '../../shared/conversations.ts'
import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import type { ActiveWork, ActiveWorkActivity } from '../../shared/activeWork.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { RunWork } from '../AgentRunSlot.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { executionInputContext } from '../../shared/ideas/executionInput.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { resolve } from 'node:path'
import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import {
  conversationTitleFromPrompt,
  isConversationTurnActive,
  queueHoldMessages,
  queuedMessagesMax,
  type ConversationActivity,
  type ConversationMessage,
  type Conversation,
  type ConversationEarlierAttemptRecord,
  type ConversationRecord,
  type ConversationTurn,
  type ConversationTurnRecord,
  type ConversationPermission,
  type ConversationStreamEvent,
  type PermissionDecision,
  type PermissionOperation,
  type QueuedMessage,
  type QueuedMessageHoldReason,
  type TurnEnd
} from '../../shared/conversations.ts'
import { permissionOperationTitle } from '../../shared/permissionOperation.ts'
import { runtimeMessageSchema, type FinishedTurnStatus } from '../providers/runtimeMessages.ts'
import type {
  AgentRuntimeProcess,
  RuntimeApprovalPolicy,
  RuntimeInput,
  StartedTurn,
  SteerOutcome
} from '../providers/AgentRuntimeProcess.ts'
import { compactionUpdatedSchema, type ThreadContext } from '../providers/threadContext.ts'
import type { RuntimeConnection } from '../providers/RuntimeConnection.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import type { TurnClock } from '../workItems/TurnClock.ts'
import { headCommit } from '../repository/git.ts'
import { ActiveTurn, type PreparedAttachments, type PreparedTurnDispatch } from './ActiveTurn.ts'
import {
  buildCapacitySnapshot,
  classifyTurnError,
  isLostSessionError,
  continuationDecision,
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
import {
  continuationTurns,
  handoffPrompt,
  removeContextFile,
  writeContextFile
} from './continuationRecords.ts'
import { mergeCitations } from './mergeCitations.ts'
import {
  describePermissionOperation,
  stringifyDetail,
  type ApprovalRequest
} from './describeActivityItem.ts'
import { SessionCompactionCoordinator } from './SessionCompactionCoordinator.ts'
import type { SteerRequest, TurnRequest } from './TurnRequest.ts'
import { cubitMethodInstructions, requestedSkills } from '../../shared/skillMethods.ts'

type Change = 'activity' | 'checkpoint' | 'both'
type ChangeListener = (conversation: Conversation, change: Change) => Promise<void> | void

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

export type ConversationRewindMode = 'native' | 'newSession' | 'noop'

export type ConversationRewindCheck =
  | {
      ok: true
      mode: ConversationRewindMode
      movedTurnCount: number
    }
  | {
      ok: false
      reason: string
    }

export interface ConversationRewindOptions {
  /** Whether another operation is already changing this Conversation. */
  changing?: boolean
  /** Live runtime process, when checking or using a verified native thread rewind. */
  process?: AgentRuntimeProcess
  /** The saved version that held the files of the Turns that move to an earlier attempt. */
  version?: number
}

interface ReplacedTurns {
  afterTurnId: string
  version?: number
  turns: ConversationTurnRecord[]
}

export interface ConversationSearchMatch {
  snippet?: SearchFragment[]
  earlierAttempt?: boolean
}

interface OpenThread {
  connection: RuntimeConnection
  threadId: string
  existing: boolean
  context: ThreadContext
  waited: boolean
  epoch: number
}

export interface RuntimeConversationOptions {
  /** Maximum time to wait for an observed native compaction before assuming a missed event. */
  compactionWaitTimeoutMs?: number
  /** Maximum bounded recovery retries after a clean pre-execution context overflow. */
  maxRecoveryAttempts?: number
  /** Where attached files are saved. A Conversation without it cannot receive any. */
  attachmentStore?: Pick<PersistenceService, 'saveAttachments' | 'attachmentPaths'>
}

interface BackgroundCompactionWatcher {
  process: AgentRuntimeProcess
  threadId: string
  unsubscribe: () => void
}

/** One permission request currently awaiting an answer in an active Turn of this process. */
export interface PendingPermission {
  conversationId: string
  conversationTitle: string
  turnId: string
  activityId: string
  projectId: string | null
  workItemId: string | null
  ideaId: string | undefined
  title: string
  detail: string
  operation?: PermissionOperation
  createdAt: string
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
  private readonly attachmentStore: RuntimeConversationOptions['attachmentStore']
  /** The latest Turn that this session started. It stays readable after it finishes. */
  private turn?: ActiveTurn
  private process?: AgentRuntimeProcess
  private unsubscribe?: () => void
  private compactionWatcher?: BackgroundCompactionWatcher
  private sending = false
  private rewinding = false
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
      earlierAttempts: [],
      selectedTurnId: null,
      status: 'idle',
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      provider: { threadId: null, turnId: null },
      target: initialTarget,
      workItemId: null,
      purpose: 'general',
      queuedMessages: []
    }
    this.id = this.record.id
    this.projectId = this.record.projectId
    this.emit = emit
    this.emitStream = emitStream
    this.coordinator = new SessionCompactionCoordinator(options.compactionWaitTimeoutMs)
    this.maxRecoveryAttempts = options.maxRecoveryAttempts ?? 1
    this.attachmentStore = options.attachmentStore
  }

  get active(): boolean {
    return isConversationTurnActive(this.record.turns.at(-1))
  }

  get title(): string {
    return this.record.title
  }

  get turnClock(): TurnClock | undefined {
    return this.turn?.clock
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

  /** Whether this Conversation has run a Turn in the current process rather than only being loaded from disk. */
  get ranInCurrentProcess(): boolean {
    return this.turn !== undefined
  }

  /** Whether in-memory Allow for Run approvals from this process currently apply to `runId`. */
  hasRunApprovalsFor(runId: string): boolean {
    return this.permissionRunId === runId && this.runPermissions.size > 0
  }

  /** An activity that belongs to this Conversation, as the list of active work shows it. */
  work(
    activity: ActiveWorkActivity,
    providerId: ProviderId | null = this.record.target?.providerId ?? null
  ): RunWork {
    return {
      activity,
      waiting: this.active && !!this.turn?.pendingPermissions.size,
      projectId: this.projectId,
      workItemId: this.record.workItemId,
      ideaId: this.record.sourceIdeaId ?? null,
      conversationId: this.id,
      providerId,
      sessionId: null
    }
  }

  /** The active Turn as active work, unless it belongs to a Run, which is listed by its place. */
  ordinaryTurnWork(): ActiveWork | null {
    const turn = this.record.turns.at(-1)
    if (!turn || !this.active || turn.runId) return null
    const activity = this.record.sourceIdeaId
      ? 'generating'
      : this.record.purpose === 'planning'
        ? 'planning'
        : 'answering'
    return {
      ...this.work(activity),
      id: turn.id,
      usesRunPlace: false,
      startedAt: turn.createdAt
    }
  }

  whenFinished(): Promise<void> {
    return this.turn?.finished.promise ?? Promise.resolve()
  }

  async setTurnDiff(turnId: string, diff: string): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn)) return
    // Only a Turn that did not finish says that no files changed.
    if (!diff && turn.status === 'completed') return
    turn.diff = diff
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  /** Records whether the repository changed while an Idea Turn read it. */
  async setChangedDuringResearch(turnId: string, changedDuringResearch: boolean): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn?.researchBaseline) return
    turn.researchBaseline = { ...turn.researchBaseline, changedDuringResearch }
    // The discussion stays the same, so its time does too: a new one would refuse drafts made from it.
    await this.changed()
  }

  summary(): ConversationSummary {
    return summarizeConversation(this.record)
  }

  /** Permission requests currently waiting for a decision in this process's active Turn. */
  pendingPermissions(): PendingPermission[] {
    const turn = this.turn
    if (!this.active || !turn || !this.process?.running || !turn.pendingPermissions.size) return []
    const pending: PendingPermission[] = []
    for (const activity of turn.record.activities) {
      if (
        activity.type !== 'permission' ||
        activity.status !== 'pending' ||
        !turn.pendingPermissions.has(activity.id)
      )
        continue
      pending.push({
        conversationId: this.record.id,
        conversationTitle: this.record.title,
        turnId: turn.record.id,
        activityId: activity.id,
        projectId: this.record.projectId,
        workItemId: this.record.workItemId,
        ideaId: this.record.sourceIdeaId,
        title: activity.title,
        detail: activity.detail,
        ...(activity.permissionOperation ? { operation: activity.permissionOperation } : {}),
        createdAt: activity.createdAt
      })
    }
    return pending
  }
  search(query: string, fuzzy: boolean): ConversationSearchMatch | null {
    const visible = ({ role, content }: ConversationMessage): string =>
      this.record.purpose === 'review' && role === 'assistant' ? getReviewMessage(content) : content
    const activeMatch = matchSearchContent(
      this.record.title,
      this.record.turns.flatMap((turn) => turn.messages.map(visible)),
      query,
      fuzzy
    )
    if (activeMatch) return activeMatch
    const earlierMessages = this.record.earlierAttempts.flatMap((attempt) =>
      attempt.turns.flatMap((turn) => turn.messages.map(visible))
    )
    const earlierMatch = matchSearchContent('', earlierMessages, query, fuzzy)
    return earlierMatch ? { ...earlierMatch, earlierAttempt: true } : null
  }
  projection(): Conversation {
    // A snapshot must never include text that a later revision will append again.
    this.flushStream()
    return {
      ...this.record,
      streamRevision: this.streamRevision,
      queuedMessages: this.record.queuedMessages.map(cloneQueuedMessage),
      turns: this.record.turns.map(projectTurn),
      earlierAttempts: this.record.earlierAttempts.map((attempt) => ({
        ...attempt,
        turns: attempt.turns.map(projectTurn)
      }))
    }
  }

  /** Checks whether rewinding to `turnId` is allowed and which provider session strategy applies. */
  canRewind(turnId: string, options: ConversationRewindOptions = {}): ConversationRewindCheck {
    if (this.active || this.sending)
      return { ok: false, reason: 'Cannot rewind while a Conversation Turn is active.' }
    if (this.rewinding || options.changing)
      return { ok: false, reason: 'Cannot rewind while the Conversation is changing.' }
    const index = this.record.turns.findIndex(({ id }) => id === turnId)
    if (index === -1) return { ok: false, reason: 'Turn was not found in the active Conversation.' }
    const movedTurnCount = this.record.turns.length - index - 1
    if (movedTurnCount === 0) return { ok: true, mode: 'noop', movedTurnCount: 0 }
    const canUseNative = Boolean(
      options.process?.running &&
      typeof options.process.rewindThread === 'function' &&
      this.record.provider.threadId &&
      // A session that works from a handoff does not hold the Turns one to one.
      this.record.provider.replayHistory === undefined
    )
    return {
      ok: true,
      mode: canUseNative ? 'native' : 'newSession',
      movedTurnCount
    }
  }

  /** Moves all active Turns after `turnId` into a new earlier attempt. */
  async rewind(
    turnId: string,
    options: ConversationRewindOptions = {}
  ): Promise<ConversationEarlierAttemptRecord | null> {
    const check = this.canRewind(turnId, options)
    if (!check.ok) throw new UserFacingError(check.reason)
    if (check.mode === 'noop') return null
    this.rewinding = true
    try {
      const index = this.record.turns.findIndex(({ id }) => id === turnId)
      const keepTurnCount = index + 1
      if (check.mode === 'native') {
        await options.process!.rewindThread!({
          threadId: this.record.provider.threadId!,
          keepTurnCount
        })
      }
      const now = new Date().toISOString()
      const before = { ...this.record }
      const attempt: ConversationEarlierAttemptRecord = {
        id: randomUUID(),
        createdAt: now,
        afterTurnId: turnId,
        ...(options.version === undefined ? {} : { version: options.version }),
        turns: this.record.turns.slice(keepTurnCount)
      }
      this.record.turns = this.record.turns.slice(0, keepTurnCount)
      this.record.earlierAttempts = [...this.record.earlierAttempts, attempt]
      this.applyActiveTurnState(now, check.mode === 'native')
      await this.saveOrRevert(before)
      return attempt
    } finally {
      this.rewinding = false
    }
  }

  /** Checks whether restoring an earlier attempt is allowed and which session strategy applies. */
  canRestoreAttempt(
    attemptId: string,
    options: ConversationRewindOptions = {}
  ): ConversationRewindCheck {
    if (this.active || this.sending)
      return { ok: false, reason: 'Cannot restore an earlier attempt while a Turn is active.' }
    if (this.rewinding || options.changing)
      return {
        ok: false,
        reason: 'Cannot restore an earlier attempt while the Conversation is changing.'
      }
    const resolved = this.resolveAttemptRestore(attemptId)
    if (!resolved) return { ok: false, reason: 'Earlier attempt was not found.' }
    const movedTurnCount =
      resolved.activeReplaced.length +
      resolved.intermediateReplaced.reduce((sum, entry) => sum + entry.turns.length, 0)
    return { ok: true, mode: 'newSession', movedTurnCount }
  }

  /** The active Turns that move away, and those that come back, when an earlier attempt returns. */
  turnsMovedBy(attemptId: string): { movedTurnIds: string[]; returnedTurnIds: string[] } {
    const resolved = this.resolveAttemptRestore(attemptId)
    return {
      movedTurnIds: resolved?.activeReplaced.map(({ id }) => id) ?? [],
      returnedTurnIds: resolved?.restoredTurns.map(({ id }) => id) ?? []
    }
  }

  /** Makes an earlier attempt active again and preserves any replaced Turns as new attempts. */
  async restoreAttempt(
    attemptId: string,
    options: ConversationRewindOptions = {}
  ): Promise<ConversationEarlierAttemptRecord[]> {
    const check = this.canRestoreAttempt(attemptId, options)
    if (!check.ok) throw new UserFacingError(check.reason)
    this.rewinding = true
    try {
      const resolved = this.resolveAttemptRestore(attemptId)
      if (!resolved) throw new UserFacingError('Earlier attempt was not found.')
      const now = new Date().toISOString()
      const before = { ...this.record }
      const created: ConversationEarlierAttemptRecord[] = []
      if (resolved.activeReplaced.length > 0) {
        created.push({
          id: randomUUID(),
          createdAt: now,
          afterTurnId: resolved.activeCutAfterTurnId,
          ...(options.version === undefined ? {} : { version: options.version }),
          turns: resolved.activeReplaced
        })
      }
      for (const replaced of resolved.intermediateReplaced) {
        created.push({
          id: randomUUID(),
          createdAt: now,
          afterTurnId: replaced.afterTurnId,
          ...(replaced.version === undefined ? {} : { version: replaced.version }),
          turns: replaced.turns
        })
      }
      this.record.turns = [...resolved.activePrefix, ...resolved.restoredTurns]
      this.record.earlierAttempts = [
        ...this.record.earlierAttempts.filter(({ id }) => !resolved.consumedIds.has(id)),
        ...created
      ]
      this.applyActiveTurnState(now, false)
      await this.saveOrRevert(before)
      return created
    } finally {
      this.rewinding = false
    }
  }

  async send(request: TurnRequest): Promise<void> {
    if (this.active || this.sending || this.rewinding)
      throw new UserFacingError('A Conversation Turn is already active.')
    this.sending = true
    try {
      await this.turn?.finishing?.catch(() => undefined)
      await this.pendingProcessStop
      this.pendingProcessStop = undefined
      const turn = this.beginTurn(request)
      const startup = new AbortController()
      turn.startup = startup
      const target = request.run?.target ?? this.record.target
      const expectedTarget = target ? { ...target } : null

      try {
        const attachments = await this.prepareAttachments(request, turn.record.id)
        await this.changed()
        const thread = await this.openThread(turn, request, expectedTarget, startup.signal)
        await revalidate(request)
        this.checkActive(turn, startup.signal)
        if (
          request.requiresAutomaticCompaction &&
          thread.context.compaction.automatic !== 'supported'
        )
          throw new UserFacingError('The provider session cannot compact its context by itself.')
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

  /** Where the latest Turn of this process works. */
  get turnDirectory(): string | undefined {
    return this.turn?.directory
  }

  /** Adds a message to the running Turn. Unless it is accepted, nothing of it is kept. */
  async steer(request: SteerRequest): Promise<SteerOutcome> {
    const { turn } = this
    if (!turn || turn.record.id !== request.turnId) return 'turnEnded'
    await turn.ready.promise
    // A recovery can compact the session, and messages must arrive in the order they were sent.
    for (let busy = turn.recovery ?? turn.steering; busy; busy = turn.recovery ?? turn.steering)
      await busy
    const delivery = this.deliverSteer(turn, request).finally(() => (turn.steering = undefined))
    turn.steering = delivery.then(
      () => undefined,
      () => undefined
    )
    return await delivery
  }

  private async deliverSteer(turn: ActiveTurn, request: SteerRequest): Promise<SteerOutcome> {
    const ended = (): boolean =>
      this.turn !== turn || !this.active || !!turn.finishing || !!turn.stop
    const { process } = this
    const { threadId, turnId } = this.record.provider
    if (ended() || !process?.running || !threadId || !turnId) return 'turnEnded'
    const attachments = await this.prepareAttachments(request, request.id)
    if (ended()) return 'turnEnded'
    const outcome = await process.steerTurn({
      threadId,
      turnId,
      input: messageInput(request.skills ?? [], withContext(request), attachments)
    })
    if (outcome !== 'accepted') return outcome
    turn.addSteeredMessage(request)
    this.saveProgress()
    return outcome
  }

  async rename(title: string): Promise<void> {
    this.record.title = title
    this.record.titleIsCustom = true
    this.touchRecord()
    await this.changed()
  }

  /** Archives or restores the Conversation. It is no activity, so the order of the list stays. */
  async setArchived(archived: boolean): Promise<void> {
    if (archived) this.record.archivedAt ??= new Date().toISOString()
    else delete this.record.archivedAt
    await this.changed()
  }

  /** Queues a message. One written for a Turn that ended early waits like the rest of its queue. */
  async enqueueMessage(message: QueuedMessage, missedTurn = false): Promise<void> {
    if (this.record.queuedMessages.length >= queuedMessagesMax)
      throw new UserFacingError(`At most ${queuedMessagesMax} messages can be queued.`)
    const hold = missedTurn ? turnEndHold(this.record.turns.at(-1)) : null
    this.record.queuedMessages.push({
      ...cloneQueuedMessage(message),
      ...(hold ? { holdReason: hold, holdDetail: queueHoldMessages[hold] } : {})
    })
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  async removeQueuedMessage(messageId: string): Promise<boolean> {
    const index = this.record.queuedMessages.findIndex(({ id }) => id === messageId)
    if (index === -1) return false
    this.record.queuedMessages.splice(index, 1)
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
    return true
  }

  async holdQueuedMessages(
    reason: QueuedMessageHoldReason,
    detail: string,
    options?: { messageId?: string; overwrite?: boolean }
  ): Promise<boolean> {
    if (!this.applyQueueHold(reason, detail, options)) return false
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
    return true
  }

  private applyQueueHold(
    reason: QueuedMessageHoldReason,
    detail: string,
    options?: { messageId?: string; overwrite?: boolean }
  ): boolean {
    let changed = false
    for (const message of this.record.queuedMessages) {
      if (options?.messageId && message.id !== options.messageId) continue
      if (!options?.messageId && !options?.overwrite && message.holdReason !== null) continue
      if (message.holdReason === reason && message.holdDetail === detail) continue
      message.holdReason = reason
      message.holdDetail = detail
      changed = true
    }
    return changed
  }

  async clearQueueHolds(): Promise<boolean> {
    let changed = false
    for (const message of this.record.queuedMessages) {
      if (message.holdReason === null && message.holdDetail === null) continue
      message.holdReason = null
      message.holdDetail = null
      changed = true
    }
    if (!changed) return false
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
    return true
  }

  /** Removes a queued message from memory right before starting its Turn saves the change. */
  takeQueuedMessage(messageId: string): QueuedMessage | undefined {
    const index = this.record.queuedMessages.findIndex(({ id }) => id === messageId)
    if (index === -1) return undefined
    const [message] = this.record.queuedMessages.splice(index, 1)
    return message
  }

  async restoreQueuedMessage(
    message: QueuedMessage,
    hold?: { reason: QueuedMessageHoldReason; detail: string }
  ): Promise<void> {
    if (this.record.queuedMessages.some(({ id }) => id === message.id)) return
    this.record.queuedMessages.unshift({
      ...cloneQueuedMessage(message),
      holdReason: hold ? hold.reason : message.holdReason,
      holdDetail: hold ? hold.detail : message.holdDetail
    })
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  async selectPermission(permission: ConversationPermission): Promise<void> {
    if (this.record.permission === permission) return
    this.record.permission = permission
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  async selectTarget(target: ConversationModelTarget): Promise<void> {
    if (this.active || this.sending || this.rewinding)
      throw new UserFacingError('Model Target cannot change during an active Turn.')
    if (this.record.target?.providerId !== target.providerId) {
      this.record.provider = { ...this.record.provider, threadId: null, turnId: null }
      this.clearWatcher(true)
    } else if (!sameModelTarget(this.record.target, target)) {
      this.coordinator.invalidatePrepared()
    }
    this.record.target = target
    this.touchRecord()
    await this.changed()
  }

  /** Names what ends the active Turn, before the provider that runs it is stopped. */
  expectEnd(endedBy: TurnEnd): void {
    if (this.turn && this.active) this.turn.stop ??= { endedBy }
  }

  /** Stops the active Turn. With an error the Turn has failed. */
  async stop(endedBy?: TurnEnd, error?: unknown): Promise<void> {
    const turn = this.turn
    if (!turn || !this.active) return
    turn.stop = { endedBy: turn.stop?.endedBy ?? endedBy, error }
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
    if (!this.process.running)
      throw new UserFacingError(
        'Permission response could not be sent because the agent is no longer running.'
      )
    if (decision === 'deny') this.process.decline(pending.requestId)
    else this.process.approve(pending.requestId)
    if (decision === 'allowForRun') this.runPermissions.add(pending.key)
    this.turn?.pendingPermissions.delete(activityId)
    this.turn?.clock.setPending(this.turn.pendingPermissions.size)
    activity.status = decision === 'deny' ? 'declined' : 'completed'
    activity.permissionDecision = decision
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
    this.clearWatcher()
    this.coordinator.processStopped()
    if (!this.active) return Promise.resolve()
    if (this.turn) {
      this.turn.stop ??= {}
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
    this.clearWatcher()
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
    delete this.record.archivedAt
    this.record.error = null
    this.record.provider.turnId = null
    if (request.rememberPermission) this.record.permission = request.permission
    if (request.newAttempt || (run && this.record.turns.at(-2)?.runId !== run.id)) {
      turn.record.startsContext = true
      this.record.provider = { threadId: null, turnId: null }
      this.clearWatcher(true)
    } else if (!this.record.provider.threadId || this.record.provider.replayHistory === true)
      // A session that never confirmed its handoff may know nothing, so another one starts.
      this.replaceSession()
    if (this.permissionRunId !== run?.id) this.runPermissions.clear()
    this.permissionRunId = run?.id
    this.touch(turn.record.createdAt)
    return turn
  }

  /** Checks and saves attachments, and finds the files of all Turns for the agent. */
  private async prepareAttachments(
    {
      attachments = [],
      attachmentPolicy = getAttachmentPolicy()
    }: Pick<TurnRequest, 'attachments' | 'attachmentPolicy'>,
    ownerId: string
  ): Promise<PreparedAttachments> {
    const issue = attachmentsIssue(
      attachments.map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      attachmentPolicy
    )
    if (issue) throw new UserFacingError(issue)
    if (attachments.length) {
      if (!this.attachmentStore)
        throw new UserFacingError('This Conversation cannot receive files.')
      await this.attachmentStore.saveAttachments(this.id, ownerId, attachments)
    }
    const saved = new Map<string, Array<string | undefined>>()
    for (const record of this.record.turns)
      for (const { id, attachmentNames } of [record, ...steeredMessages(record)])
        if (this.attachmentStore && attachmentNames?.length)
          saved.set(id, await this.attachmentStore.attachmentPaths(this.id, id))
    if (attachments.length)
      saved.set(ownerId, await this.attachmentStore!.attachmentPaths(this.id, ownerId))
    const inputs: RuntimeInput[] = []
    const paths: string[] = []
    for (const [index, { mimeType, data }] of attachments.entries()) {
      const path = saved.get(ownerId)?.[index]
      if (!path) throw new UserFacingError('An attached file could not be saved.')
      paths.push(path)
      if (mimeType.startsWith('image/'))
        inputs.push({ type: 'image', url: `data:${mimeType};base64,${data}` })
    }
    return { inputs, paths, saved }
  }

  /** The earlier Turns that the current session may know. */
  private retainedTurns(): ConversationTurnRecord[] {
    const { turns } = this.record
    const run = turns.at(-1)?.runId
    const retained = continuationTurns(turns).slice(0, -1)
    return run ? retained.filter(({ runId }) => run === runId) : retained
  }

  /** Leaves the provider session. The next one receives the retained records, also after a restart. */
  private replaceSession(): void {
    this.record.provider.threadId = null
    this.record.provider.replayHistory = this.retainedTurns().length ? true : undefined
    this.coordinator.resetSession()
  }

  /**
   * Resumes the provider thread, or starts a new one if there is none or it was lost. Also waits
   * for any observed in-progress native compaction and reads the authoritative thread context.
   */
  private async openThread(
    turn: ActiveTurn,
    request: TurnRequest,
    target: ConversationModelTarget | null,
    signal: AbortSignal
  ): Promise<OpenThread> {
    for (let attempt = 0; ; attempt++) {
      let resuming: AgentRuntimeProcess | undefined
      try {
        this.checkActive(turn, signal)
        const connection = await request.connect(request.run?.target ?? this.record.target, signal)
        this.checkActive(turn, signal)
        this.attachProcess(connection.process)
        const prevId = this.record.provider.threadId
        let waited = false
        const waitNative = async (id: string): Promise<void> => {
          if (!this.coordinator.isNativeCompacting(id)) return
          waited = true
          await this.coordinator.waitForNative(id, signal)
          this.assertValid(turn, request, target, connection, id, signal)
        }
        if (prevId) await waitNative(prevId)
        const preEpoch = this.coordinator.sessionEpoch
        const preCompact = this.coordinator.compactionEpoch
        const readCtx = (id: string): Promise<ThreadContext | null> =>
          this.coordinator.readContext(
            connection.process,
            { threadId: id, cwd: request.cwd, model: connection.model },
            signal
          )
        const preCtx = prevId ? await readCtx(prevId) : null
        this.checkActive(turn, signal)
        if (prevId) resuming = connection.process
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
            ...(prevId ? { threadId: prevId } : { singleTurn: request.singleTurn })
          },
          signal
        )
        resuming = undefined
        this.checkActive(turn, signal)
        const changed = prevId !== null && thread.id !== prevId
        if (changed) this.replaceSession()
        this.record.provider.threadId = thread.id
        await this.changed()
        await waitNative(thread.id)
        const same = !changed && prevId !== null
        const context =
          preCtx &&
          same &&
          this.coordinator.sessionEpoch === preEpoch &&
          this.coordinator.compactionEpoch === preCompact
            ? preCtx
            : ((await readCtx(thread.id)) ?? unknownThreadContext)
        return {
          connection,
          threadId: thread.id,
          existing: same && (this.record.turns.length > 1 || context.used.status === 'measured'),
          context,
          waited,
          epoch: this.coordinator.sessionEpoch
        }
      } catch (error) {
        if (
          !this.active ||
          signal.aborted ||
          turn.stop ||
          this.pendingProcessStop ||
          error instanceof DispatchValidationError
        )
          throw error
        if (resuming?.running && isLostSessionError(error)) this.replaceSession()
        else if (attempt > 0) throw error
      }
    }
  }

  private async startTurn(
    turn: ActiveTurn,
    request: TurnRequest,
    opened: OpenThread,
    target: ConversationModelTarget | null,
    attachments: PreparedAttachments,
    signal: AbortSignal
  ): Promise<void> {
    const state = await this.prepareDispatch(turn, request, opened, target, attachments)
    const started = await this.orFreshSession(turn, state, signal, () =>
      this.deliver(turn, state, opened.waited, signal)
    )
    this.record.provider.turnId = started.id
    if (turn.record.method) turn.record.method.dispatched = state.skills.map(({ id }) => id)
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

  /** Builds what a session receives, with the retained records if it replaces another one. */
  private async prepareDispatch(
    turn: ActiveTurn,
    request: TurnRequest,
    opened: OpenThread,
    target: ConversationModelTarget | null,
    attachments: PreparedAttachments
  ): Promise<PreparedTurnDispatch> {
    const { connection, threadId, existing, context } = opened
    const current = withContext(request) + executionInputContext(turn.record.executionInput)
    const skills = request.method ? requestedSkills(request.method) : (request.skills ?? [])
    const estimate = (pendingInput: string, isExisting: boolean): ContextBudgetEstimate =>
      estimatePendingBudget({
        pendingInput,
        instructions: this.coordinator.pendingInstructions(
          threadId,
          request.developerInstructions,
          isExisting
        ),
        skills,
        attachments: request.attachments ?? [],
        attachmentPathListing: fileListing(attachments)
      })
    const { replayHistory } = this.record.provider
    let prompt = current
    let handoff: PreparedTurnDispatch['handoff']
    if (replayHistory === true) {
      const { effectiveTokens, reservedOutputTokens, usedTokens, pendingTokens } =
        buildCapacitySnapshot(
          context,
          estimate(current, false).totalPendingTokens,
          request.contextTokens
        )
      handoff = { revision: await repositoryRevision(request.cwd) }
      prompt = handoffPrompt({
        conversationId: this.id,
        turns: this.retainedTurns(),
        stage: await request.stageRecord?.(),
        attachmentPaths: attachments.saved,
        request: current,
        freeTokens:
          effectiveTokens === null
            ? null
            : Math.max(
                0,
                effectiveTokens - (reservedOutputTokens ?? 0) - (usedTokens ?? 0) - pendingTokens
              ),
        revision: handoff.revision
      })
    }
    if (replayHistory !== undefined || request.evidence) {
      turn.hasContextFile = true
      await writeContextFile(
        this.id,
        replayHistory === undefined ? [] : this.retainedTurns(),
        attachments.saved,
        request.evidence
      )
    }
    const budget = (isExisting: boolean): ContextBudgetEstimate => estimate(prompt, isExisting)
    return {
      request,
      connection,
      threadId,
      existing,
      target,
      epoch: opened.epoch,
      input: messageInput(skills, prompt, attachments),
      attachments,
      ...(handoff ? { handoff } : {}),
      skills,
      context,
      pending: budget(existing),
      budget
    }
  }

  /** Dispatches prepared input once it is known to fit, compacting the session first if needed. */
  private async deliver(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    nativeWaited: boolean,
    signal: AbortSignal
  ): Promise<StartedTurn> {
    const { request } = state
    let decision = evaluatePreDispatchPolicy({
      context: state.context,
      catalogContextTokens: request.contextTokens,
      hasExistingSession: state.existing,
      pending: state.pending,
      compactionAlreadyAttempted: turn.compactionAttempts > 0
    })
    let waited = nativeWaited || state.handoff !== undefined
    if (decision.action === 'compact') {
      waited = true
      decision = await this.runCompaction(turn, state, decision.allowDispatchIfUnsupported, signal)
    }
    if (decision.action === 'require_continuation')
      throw new ContinuationRequiredError(
        this.setContinuation(turn, state, decision.reason, decision.capacity, decision.detail)
      )
    if (waited) await request.validateMethod?.()
    await request.validateContext?.()
    if (state.handoff && state.handoff.revision !== (await repositoryRevision(request.cwd)))
      throw new DispatchValidationError('The repository changed before the Turn could start.')
    this.assertValid(
      turn,
      request,
      state.target,
      state.connection,
      state.threadId,
      signal,
      state.epoch
    )
    turn.dispatchState = state
    // An earlier overflow can be reported before its own start is, which leaves its Turn here.
    this.record.provider.turnId = null
    return await this.dispatchStartTurn(turn, state, signal)
  }

  /**
   * Continues in a new session if the current one is full and the provider did not start the Turn.
   * This happens once per Turn, because only an existing session can be replaced.
   */
  private async orFreshSession(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal,
    operation: () => Promise<StartedTurn>
  ): Promise<StartedTurn> {
    try {
      const started = await operation()
      if (
        started.status === 'failed' &&
        state.existing &&
        isLostSessionError(turnFailure(started.error))
      )
        throw new UserFacingError(turnFailure(started.error))
      return started
    } catch (error) {
      if (
        !(
          isLostSessionError(error) ||
          (isContinuationRequiredError(error) && error.requirement.freshSessionEligible)
        ) ||
        !state.existing ||
        turn.hasExecutionEvidence ||
        turn.stop ||
        signal.aborted
      )
        throw error
    }
    turn.continuationRequirement = undefined
    turn.lastFailureKind = undefined
    this.replaceSession()
    const opened = await this.openThread(turn, state.request, state.target, signal)
    const fresh = await this.prepareDispatch(
      turn,
      state.request,
      opened,
      state.target,
      state.attachments
    )
    return await this.deliver(turn, fresh, opened.waited, signal)
  }

  private async runProviderTurn(
    state: PreparedTurnDispatch,
    signal: AbortSignal
  ): Promise<StartedTurn> {
    const started = await state.connection.process.startTurn(
      {
        threadId: state.threadId,
        cwd: state.request.cwd,
        approvalPolicy: approvalPolicy(state.request.permission),
        sandbox: state.request.permission === 'restricted' ? 'read-only' : 'workspace-write',
        input: state.input,
        readableFiles: [...state.attachments.saved.values()]
          .flat()
          .filter((path) => path !== undefined),
        ...(state.connection.model ? { model: state.connection.model } : {}),
        ...(state.connection.effort ? { effort: state.connection.effort } : {})
      },
      signal
    )
    this.coordinator.noteInstructions(state.threadId, state.request.developerInstructions)
    return started
  }

  private async retryOverflow(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal,
    cause?: unknown
  ): Promise<StartedTurn> {
    const blocker = await this.prepareOverflowRetry(turn, state, signal)
    if (blocker)
      throw new ContinuationRequiredError(
        this.setContinuation(turn, state, blocker.reason, blocker.capacity, blocker.detail),
        cause === undefined ? undefined : { cause }
      )
    let retried: StartedTurn
    try {
      retried = await this.runProviderTurn(state, signal)
    } catch (error) {
      if (signal.aborted || turn.stop) throw error
      turn.lastFailureKind = classifyTurnError(error)
      if (turn.lastFailureKind === 'context_overflow')
        throw new ContinuationRequiredError(
          this.setContinuation(turn, state, 'repeated_overflow'),
          {
            cause: error
          }
        )
      throw error
    }
    if (retried.status === 'failed') {
      turn.lastFailureKind = classifyTurnError(turnFailure(retried.error))
      if (turn.lastFailureKind === 'context_overflow')
        throw new ContinuationRequiredError(this.setContinuation(turn, state, 'repeated_overflow'))
    }
    return retried
  }

  private async dispatchStartTurn(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal
  ): Promise<StartedTurn> {
    try {
      const started = await this.runProviderTurn(state, signal)
      if (started.status === 'failed' && !turn.stop && !signal.aborted) {
        turn.lastFailureKind = classifyTurnError(turnFailure(started.error))
        if (turn.lastFailureKind === 'context_overflow')
          return await this.retryOverflow(turn, state, signal)
      }
      return started
    } catch (error) {
      if (signal.aborted || turn.stop) throw error
      turn.lastFailureKind = classifyTurnError(error)
      if (turn.lastFailureKind !== 'context_overflow') throw error
      return await this.retryOverflow(turn, state, signal, error)
    }
  }

  private async runCompaction(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    allowUnsupported: boolean,
    signal: AbortSignal
  ): Promise<PreDispatchDecision> {
    turn.compactionAttempts++
    const req = { threadId: state.threadId, cwd: state.request.cwd, model: state.connection.model }
    const out = await this.coordinator.compact(state.connection.process, req, signal)
    this.checkActive(turn, signal)
    state.context =
      (await this.coordinator.readContext(state.connection.process, req, signal)) ??
      unknownThreadContext
    this.checkActive(turn, signal)
    state.pending = state.budget(state.existing)
    const cap = stateCapacity(state)
    if (out.status === 'unsupported' && allowUnsupported)
      return { action: 'dispatch', capacity: cap }
    if (out.status !== 'completed')
      return continuationDecision(
        out.status === 'cancelled'
          ? 'native_compaction_cancelled'
          : out.status === 'unsupported'
            ? 'native_compaction_unsupported'
            : 'native_compaction_failed',
        cap,
        out.status === 'failed' ? out.message : undefined
      )
    return evaluatePreDispatchPolicy({
      context: state.context,
      catalogContextTokens: state.request.contextTokens,
      hasExistingSession: state.existing,
      pending: state.pending,
      compactionAlreadyAttempted: true
    })
  }

  private async prepareOverflowRetry(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    signal: AbortSignal
  ): Promise<Extract<PreDispatchDecision, { action: 'require_continuation' }> | null> {
    const cap = stateCapacity(state)
    if (turn.hasExecutionEvidence) return continuationDecision('partially_executed_turn', cap)
    if (!state.existing) return continuationDecision('oversized_first_request', cap)
    if (turn.recoveryAttempts >= this.maxRecoveryAttempts || turn.compactionAttempts > 0)
      return continuationDecision('repeated_overflow', cap)
    if (this.coordinator.isNativeCompacting(state.threadId)) {
      await this.coordinator.waitForNative(state.threadId, signal)
      this.checkActive(turn, signal)
    }
    if (state.context.compaction.manual === 'unsupported')
      return continuationDecision('native_compaction_unsupported', cap)
    turn.recoveryAttempts++
    const post = await this.runCompaction(turn, state, false, signal)
    if (post.action === 'require_continuation') return post
    await revalidate(state.request)
    this.assertValid(
      turn,
      state.request,
      state.target,
      state.connection,
      state.threadId,
      signal,
      state.epoch
    )
    return null
  }

  private async recoverAsyncFailure(
    turn: ActiveTurn,
    failure: string,
    lostSession: boolean
  ): Promise<void> {
    const controller = new AbortController()
    turn.recoveryController = controller
    const recovery = (async (): Promise<void> => {
      try {
        await turn.ready.promise
        if (turn.stop || controller.signal.aborted) return await this.finishStop(turn)
        const state = turn.dispatchState
        if (!state) return await this.finish('failed', 'Conversation Turn failed.')
        this.record.provider.turnId = null
        const retried = await this.orFreshSession(turn, state, controller.signal, () => {
          if (lostSession) throw new UserFacingError(failure)
          return this.retryOverflow(turn, state, controller.signal)
        })
        this.record.provider.turnId = retried.id
        await this.changed()
        if (retried.status !== 'inProgress')
          await this.finish(
            retried.status,
            retried.status === 'failed' ? turnFailure(retried.error) : null
          )
      } catch (error) {
        if (turn.stop || controller.signal.aborted) return await this.finishStop(turn)
        if (isContinuationRequiredError(error)) {
          turn.continuationRequirement = error.requirement
          turn.lastFailureKind = 'context_overflow'
          return await this.finish('failed', error.message)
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

  private setContinuation(
    turn: ActiveTurn,
    state: PreparedTurnDispatch,
    reason: ContinuationReason,
    capacity = stateCapacity(state),
    detail?: string
  ): ContinuationRequirement {
    const req = createContinuationRequirement({
      reason: reason === 'oversized_first_request' && state.handoff ? 'oversized_handoff' : reason,
      conversationId: this.id,
      turnId: turn.record.id,
      threadId: state.threadId,
      model: state.connection.model ?? state.target?.modelId ?? null,
      capacity,
      detail
    })
    turn.continuationRequirement = req
    turn.lastFailureKind = 'context_overflow'
    return req
  }

  private checkActive(turn: ActiveTurn, signal: AbortSignal): void {
    if (signal.aborted || turn.stop) throw new UserFacingError('Conversation Turn was cancelled.')
  }

  private assertValid(
    turn: ActiveTurn,
    request: TurnRequest,
    target: ConversationModelTarget | null,
    connection: RuntimeConnection,
    threadId: string,
    signal: AbortSignal,
    epoch?: number
  ): void {
    this.checkActive(turn, signal)
    if (
      this.turn !== turn ||
      !this.active ||
      this.record.provider.threadId !== threadId ||
      this.process !== connection.process ||
      !connection.process.running ||
      (epoch !== undefined && this.coordinator.sessionEpoch !== epoch) ||
      !sameModelTarget(request.run?.target ?? this.record.target, target) ||
      turn.permission !== request.permission
    )
      throw new DispatchValidationError('Conversation state changed before the Turn could start.')
  }

  private attachProcess(process: AgentRuntimeProcess): void {
    if (this.compactionWatcher) {
      const same = this.compactionWatcher.process === process
      this.clearWatcher(!same)
    }
    if (this.process === process) return
    if (this.process) this.coordinator.resetSession()
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  private watchCompaction(process: AgentRuntimeProcess, threadId: string): void {
    this.clearWatcher()
    if (!process.running || !this.coordinator.isNativeCompacting(threadId)) return
    const unsubscribe = process.onMessage((msg) => {
      const p = compactionUpdatedSchema.safeParse(msg)
      if (!p.success) return false
      const ok = this.coordinator.observeCompaction(p.data, this.record.provider.threadId)
      if (ok && !this.coordinator.isNativeCompacting(threadId)) this.clearWatcher()
      return ok
    })
    this.compactionWatcher = { process, threadId, unsubscribe }
  }

  private clearWatcher(reset = false): void {
    this.compactionWatcher?.unsubscribe()
    this.compactionWatcher = undefined
    if (reset) this.coordinator.resetSession()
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
    // A provider that is stopped can report the end of its Turn as a failure.
    if (turn.stop?.error !== undefined || (status === 'failed' && turn.stop?.endedBy)) {
      void this.finishStop(turn).catch(reportUnexpectedError)
      return
    }
    if (status === 'failed') {
      const failure = turnFailure(error)
      const kind = classifyTurnError(failure)
      turn.lastFailureKind = kind
      const lostSession = turn.dispatchState?.existing === true && isLostSessionError(failure)
      if ((kind === 'context_overflow' || lostSession) && !turn.stop && turn.dispatchState) {
        void this.recoverAsyncFailure(turn, failure, lostSession).catch(reportUnexpectedError)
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
    if (message.method === 'item/tool/requestUserInput') {
      turn.addActivity({
        providerItemId: String(message.id),
        type: 'userInput',
        status: approvalStatuses[decision],
        title: 'External tool request declined',
        detail: message.params.reason ?? stringifyDetail(message.params)
      })
      if (decision === 'decline') this.process?.decline(message.id)
      this.saveProgress()
      return
    }
    const operation = describePermissionOperation(
      turn.directory,
      message,
      turn.announcedItem(message.params.itemId)
    )
    const activity = turn.addActivity({
      providerItemId: String(message.id),
      type: 'permission',
      status: approvalStatuses[decision],
      title: permissionOperationTitle(operation),
      detail: '',
      permissionOperation: operation,
      ...(decision === 'remembered' ? { permissionDecision: 'allowForRun' } : {})
    })
    if (decision === 'ask')
      turn.pendingPermissions.set(activity.id, {
        requestId: message.id,
        key: permissionKey(turn, message)
      })
    else if (decision === 'decline') this.process?.decline(message.id)
    else this.process?.approve(message.id)
    turn.clock.setPending(turn.pendingPermissions.size)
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
      void this.stop(undefined, 'Assistant output exceeded the maximum length.').catch(() => {})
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
      turn.clock.stop()
      await turn.steering
      this.flushStream()
      this.closePendingActivity(turn, reported)
      const previousProcess = this.process
      const threadId = this.record.provider.threadId
      const couldWrite = turn.permission !== 'restricted' && !!turn.dispatchState
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.process = undefined
      turn.dispatchState = undefined
      if (previousProcess && threadId && this.coordinator.isNativeCompacting(threadId)) {
        this.watchCompaction(previousProcess, threadId)
      } else {
        this.clearWatcher()
      }
      await this.changeQueue
      const planError =
        reported === 'completed' && this.expectsPlan(turn) ? turn.resolvePlan() : undefined
      const status = planError ? 'failed' : reported
      const error = status === 'failed' ? turnError(planError ?? reportedError) : null
      if (status === 'failed' && !turn.lastFailureKind) {
        turn.lastFailureKind = classifyTurnError(planError ?? reportedError)
      }
      if (status === 'completed' && turn.concludeReview) {
        // An answer whose worktree cannot be read stays without a verdict.
        const verdict = await turn
          .concludeReview(assistantText(turn.record))
          .catch(reportUnexpectedError)
        if (verdict) turn.record.reviewVerdict = verdict
      }
      turn.record.status = status
      turn.record.error = error
      if (status !== 'completed') {
        turn.record.endedBy = turn.stop?.endedBy
        if (!couldWrite) turn.record.diff = ''
      }
      this.record.status = status
      this.record.error = error
      const hold = turnEndHold(turn.record)
      if (hold) this.applyQueueHold(hold, queueHoldMessages[hold])
      if (turn.hasContextFile) await removeContextFile(this.id).catch(reportUnexpectedError)
      if (
        this.record.provider.replayHistory === true &&
        (status === 'completed' || turn.hasExecutionEvidence)
      )
        this.record.provider.replayHistory = false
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
    if (this.active) void this.stop(undefined, error).catch(() => {})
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

  /** Notes a change of the Conversation that does not belong to its latest Turn. */
  private touchRecord(at = new Date().toISOString()): void {
    this.record.updatedAt = at
  }

  private touch(at = new Date().toISOString()): void {
    this.touchRecord(at)
    const turn = this.record.turns.at(-1)
    if (turn) turn.updatedAt = at
  }

  private applyActiveTurnState(now: string, keepSession: boolean): void {
    const latest = this.record.turns.at(-1)
    this.record.selectedTurnId = latest?.id ?? null
    this.record.status = latest ? latest.status : 'idle'
    this.record.error = latest ? latest.error : null
    if (!this.record.titleIsCustom) {
      const firstPrompt = this.record.turns[0]?.messages.find(
        ({ role }) => role === 'user'
      )?.content
      this.record.title = firstPrompt
        ? conversationTitleFromPrompt(firstPrompt)
        : 'New Conversation'
    }
    this.turn = undefined
    const latestRunId = latest?.runId ?? undefined
    if (this.permissionRunId !== latestRunId) {
      this.runPermissions.clear()
      this.permissionRunId = latestRunId
    }
    if (keepSession) {
      this.record.provider = {
        threadId: this.record.provider.threadId,
        turnId: null
      }
      this.coordinator.invalidatePrepared()
    } else {
      this.clearWatcher(true)
      // The next send hands the retained records to a new session.
      this.record.provider = { threadId: null, turnId: null }
    }
    this.record.updatedAt = now
  }

  /** Saves moved Turns, or puts them back so that the move can be tried again. */
  private async saveOrRevert(before: ConversationRecord): Promise<void> {
    try {
      await this.changed()
    } catch (error) {
      Object.assign(this.record, before)
      throw error
    }
  }

  private resolveAttemptRestore(attemptId: string): {
    activePrefix: ConversationTurnRecord[]
    activeReplaced: ConversationTurnRecord[]
    activeCutAfterTurnId: string | null
    consumedIds: Set<string>
    intermediateReplaced: ReplacedTurns[]
    restoredTurns: ConversationTurnRecord[]
  } | null {
    const initial = this.record.earlierAttempts.find(({ id }) => id === attemptId)
    if (!initial) return null
    let current: ConversationEarlierAttemptRecord = initial
    const consumedIds = new Set<string>([current.id])
    const segments: ConversationTurnRecord[][] = [current.turns]
    const intermediateReplaced: ReplacedTurns[] = []

    for (;;) {
      const anchor: string | null = current.afterTurnId
      if (anchor === null) {
        return {
          activePrefix: [],
          activeReplaced: this.record.turns.slice(),
          activeCutAfterTurnId: null,
          consumedIds,
          intermediateReplaced,
          restoredTurns: segments.flat()
        }
      }
      const activeIndex = this.record.turns.findIndex(({ id }) => id === anchor)
      if (activeIndex !== -1) {
        return {
          activePrefix: this.record.turns.slice(0, activeIndex + 1),
          activeReplaced: this.record.turns.slice(activeIndex + 1),
          activeCutAfterTurnId: anchor,
          consumedIds,
          intermediateReplaced,
          restoredTurns: segments.flat()
        }
      }
      const parent: ConversationEarlierAttemptRecord | undefined = this.record.earlierAttempts.find(
        (candidate) =>
          !consumedIds.has(candidate.id) && candidate.turns.some(({ id }) => id === anchor)
      )
      if (!parent) return null
      const parentIndex = parent.turns.findIndex(({ id }) => id === anchor)
      consumedIds.add(parent.id)
      const parentSuffix = parent.turns.slice(parentIndex + 1)
      if (parentSuffix.length > 0)
        intermediateReplaced.push({
          afterTurnId: anchor,
          version: parent.version,
          turns: parentSuffix
        })
      segments.unshift(parent.turns.slice(0, parentIndex + 1))
      current = parent
    }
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

const stateCapacity = (s: PreparedTurnDispatch): ReturnType<typeof buildCapacitySnapshot> =>
  buildCapacitySnapshot(s.context, s.pending.totalPendingTokens, s.request.contextTokens)

const sameModelTarget = (
  a: ConversationModelTarget | null,
  b: ConversationModelTarget | null
): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.providerId === b.providerId &&
    a.modelId === b.modelId &&
    (a.effort ?? null) === (b.effort ?? null))

/** Why queued messages wait after a Turn, or null if the next one may start. */
function turnEndHold(
  turn?: ConversationTurnRecord
): Extract<QueuedMessageHoldReason, keyof typeof queueHoldMessages> | null {
  if (turn?.status === 'failed') return 'failed'
  if (turn?.status !== 'interrupted') return null
  return turn.endedBy === 'quit' || turn.endedBy === 'restart' ? 'restarted' : 'stopped'
}

/** The text of a message, followed by the context that it quotes. */
function withContext({ prompt, context }: Pick<TurnRequest, 'prompt' | 'context'>): string {
  const quoted = renderContextChips(context ?? [])
  return quoted ? `${prompt}\n\n${quoted}` : prompt
}

function fileListing({ paths }: PreparedAttachments): string {
  return paths.length ? `\n\nAttached files:\n${paths.join('\n')}` : ''
}

function messageInput(
  skills: readonly { name: string; path: string }[],
  text: string,
  attachments: PreparedAttachments
): RuntimeInput[] {
  return [
    ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
    { type: 'text', text: `${text}${fileListing(attachments)}` },
    ...attachments.inputs
  ]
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

function projectTurn(turn: ConversationTurnRecord): ConversationTurn {
  return {
    ...turn,
    ...(turn.timing ? { timing: { ...turn.timing } } : {}),
    messages: turn.messages.map((message) => ({
      ...message,
      ...(message.context ? { context: structuredClone(message.context) } : {})
    })),
    activities: turn.activities.map((activity) => ({ ...activity })),
    prompt: turn.messages.find(({ role }) => role === 'user')?.content ?? '',
    assistantText: assistantText(turn)
  }
}

function assistantText({ messages }: ConversationTurnRecord): string {
  return messages
    .filter(({ role }) => role === 'assistant')
    .map(({ content }) => content)
    .join('')
}

async function revalidate(request: TurnRequest): Promise<void> {
  await request.validateMethod?.()
  await request.validateContext?.()
}

/** The commit that is checked out, or null outside a repository and before its first commit. */
async function repositoryRevision(cwd: string): Promise<string | null> {
  return await headCommit(cwd).catch(() => null)
}

/** Whether every action of a command is understood and reads only inside the workspace. */
function cloneQueuedMessage(message: QueuedMessage): QueuedMessage {
  return {
    ...message,
    attachmentNames: [...message.attachmentNames],
    attachmentMimeTypes: [...message.attachmentMimeTypes],
    ...(message.context ? { context: structuredClone(message.context) } : {})
  }
}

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
