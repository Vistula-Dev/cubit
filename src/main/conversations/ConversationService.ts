import type { ActiveWork } from '../../shared/activeWork.ts'
import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import {
  archiveBlockedReason,
  conversationRequestSchema,
  conversationWorkingMessage,
  isConversationTurnActive,
  type ConversationPermission,
  queueHoldMessages,
  type ConversationEarlierAttemptRecord,
  type ConversationRecord,
  type ConversationReply,
  type ConversationRequest,
  type OpenConversationReply,
  type TurnEnd
} from '../../shared/conversations.ts'
import type { DiscussionContext } from '../../shared/ideas/discussionContext.ts'
import type { PersistedAppState, PersistenceResult } from '../persistence/PersistenceService.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { RestoreVersion } from '../workItems/restoreVersion.ts'
import { SavedVersions } from '../workItems/SavedVersions.ts'
import { WorkItemRuns, recoverInterruptedWorkItem } from '../workItems/WorkItemRuns.ts'
import { SavedState } from '../persistence/SavedState.ts'
import { CitationRecovery } from './CitationRecovery.ts'
import { IdeaAgents } from './IdeaAgents.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import { CheckoutGuard } from './CheckoutGuard.ts'
import { ConversationDirectories } from './ConversationDirectories.ts'
import { ConversationMethods } from './ConversationMethods.ts'
import {
  findAttachmentOwner,
  isPlanningConversation,
  recoverRecord,
  withDiscussionContext,
  withoutProviderSession
} from './conversationRecords.ts'
import { ConversationSessions } from './ConversationSessions.ts'
import { ConversationTurns } from './ConversationTurns.ts'
import { MessageQueue } from './MessageQueue.ts'
import { removeContextFile } from './continuationRecords.ts'
import { ModelTargets } from './ModelTargets.ts'
import type {
  ConversationRewindCheck,
  ConversationRewindOptions,
  PendingPermission,
  RuntimeConversation
} from './RuntimeConversation.ts'
import { SendRefusedError } from './SendRefusedError.ts'
import { publicSkills, SkillCatalog } from './skills/SkillCatalog.ts'
import { SkillMethodError } from './skills/SkillMethodError.ts'
import { SkillPresets, type PresetRequest } from './skills/SkillPresets.ts'
import { describeBranches } from './turnBranch.ts'
import { buildRetrySummary } from './retrySummary.ts'
import { TurnDiffs } from './TurnDiffs.ts'
import { ImplementationWorkflow } from './workflows/ImplementationWorkflow.ts'
import { PlanningWorkflow } from './workflows/PlanningWorkflow.ts'
import { ReviewWorkflow } from './workflows/ReviewWorkflow.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

type Action = ConversationRequest['action']
type RequestFor<A extends Action> = Extract<ConversationRequest, { action: A }>

/** Actions that move a Work Item forward, which bring its linked task up to date and check its Workspace first. */
const executionActions: ReadonlySet<Action> = new Set([
  'startPlanning',
  'acceptPlan',
  'retryPlanning',
  'retryImplementation',
  'restartMethod',
  'send',
  'resumeQueue',
  'finishImplementation',
  'finalizeReview',
  'completeReview',
  'retryReview',
  'generateReviewChanges',
  'applyReviewChanges'
])

/** Shown when an action fails for a reason that was not written for the user. */
const failureMessages: Partial<Record<Action, string>> = {
  listSkills: 'Skills could not be loaded.',
  readAttachment: 'Attachment is unavailable.',
  gitContext: 'Git branches are unavailable.',
  retrySummary: 'Retry summary could not be loaded.',
  rename: 'Conversation could not be renamed.',
  delete: 'Conversation could not be deleted.',
  archive: 'Conversation could not be archived.',
  restore: 'Conversation could not be restored.',
  respondToPermission: 'Permission response could not be sent.',
  selectPermission: 'Permission level could not be updated.',
  stop: 'Conversation could not be stopped.',
  removeQueuedMessage: 'Queued message could not be removed.',
  resumeQueue: 'Queue could not be resumed.',
  send: 'Conversation Turn could not start. Check its provider and the Project repository.'
}

/** Answers Conversation requests by passing each one to the part that owns it. */
export class ConversationService {
  readonly ideaAgents: IdeaAgents
  readonly savedVersions: SavedVersions
  private readonly context: WorkflowContext
  private readonly catalog: SkillCatalog
  private readonly presets: SkillPresets
  private readonly citations: CitationRecovery
  private readonly planning: PlanningWorkflow
  private readonly implementation: ImplementationWorkflow
  private readonly review: ReviewWorkflow
  private readonly turns: ConversationTurns
  private readonly queue: MessageQueue
  private readonly restoreVersion: RestoreVersion
  private loadFailure: string | null = null

  constructor(dependencies: ConversationDependencies) {
    const store = new SavedState(dependencies.persistence)
    const sessions: ConversationSessions = new ConversationSessions(dependencies, store, {
      changed: async (conversation) => {
        await runs.update(conversation)
        await this.planning.recordTurn(conversation)
        this.queue.onConversationChanged(conversation)
      },
      methodRestartAvailable: (...subject) => methods.restartAvailable(...subject)
    })
    const runs = new WorkItemRuns(store, {
      claim: dependencies.claimRun,
      release: dependencies.releaseRun,
      describe: dependencies.describeRun,
      changed: (workItemId) =>
        sessions.announceWhere((conversation) => conversation.workItemId === workItemId)
    })
    const directories = new ConversationDirectories(dependencies, store, sessions)
    this.catalog = new SkillCatalog(dependencies, directories, (scopeId) =>
      this.announceMethods(scopeId)
    )
    const methods: ConversationMethods = new ConversationMethods(
      dependencies.persistence.captures,
      this.catalog,
      store,
      directories,
      dependencies.workItemDirectory
    )
    const models = new ModelTargets(dependencies)
    const diffs = new TurnDiffs(sessions, async (session, turnId) => {
      if (session.projection().purpose !== 'implementation') return
      await savedVersions.save({
        conversationId: session.id,
        trigger: 'turnFinished',
        turnId
      })
    })
    const savedVersions = new SavedVersions({
      dependencies,
      store,
      sessions,
      models,
      diffs
    })
    this.savedVersions = savedVersions
    this.context = {
      dependencies,
      store,
      sessions,
      directories,
      models,
      methods,
      runs,
      diffs,
      checkouts: new CheckoutGuard((conversationId) => diffs.diffSettled(conversationId)),
      savedVersions
    }
    this.restoreVersion = new RestoreVersion(this.context, (session) => this.isBusy(session))
    this.ideaAgents = new IdeaAgents(this.context)
    this.presets = new SkillPresets(this.catalog, methods.skillMethods, store)
    this.citations = new CitationRecovery(dependencies.connect, sessions)
    this.planning = new PlanningWorkflow(this.context)
    this.review = new ReviewWorkflow(this.context)
    this.implementation = new ImplementationWorkflow(
      this.context,
      this.planning,
      this.review,
      (conversationId) =>
        this.queue.hold(
          conversationId,
          'implementationAccepted',
          queueHoldMessages.implementationAccepted,
          { overwrite: true }
        )
    )
    this.turns = new ConversationTurns(this.context, {
      planning: this.planning,
      review: this.review
    })
    this.queue = new MessageQueue(sessions, dependencies.persistence, {
      prepareQueued: (session, request) => this.turns.prepareQueued(session, request),
      validateBeforeStart: (session, message, options) =>
        this.turns.validateQueuedStart(session, message, options),
      startQueued: (session, message, attachments) =>
        this.turns.sendQueued(session, message, attachments),
      isBusy: (session) => this.isBusy(session),
      waitUntilSettled: async (session) => {
        await session.whenFinished()
        await this.settled(session.id)
      }
    })
  }

  /** Restores saved Conversations. A failure is also reported by every later request. */
  async load(): Promise<PersistenceResult<void>> {
    const saved = await this.context.dependencies.persistence.load()
    if (!saved.ok) {
      this.loadFailure = saved.error.message
      return saved
    }
    try {
      await this.restore(saved.value)
      this.loadFailure = null
      return { ok: true, value: undefined }
    } catch (cause) {
      reportUnexpectedError(cause)
      this.loadFailure = 'Could not restore persisted Conversations.'
      return { ok: false, error: { code: 'invalid', message: this.loadFailure, cause } }
    }
  }

  request<Request extends ConversationRequest>(
    input: Request
  ): Promise<ConversationReply<Request['action']>>
  request(input: unknown): Promise<ConversationReply>
  async request(input: unknown): Promise<ConversationReply> {
    const parsed = conversationRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid Conversation request.' }
    if (this.loadFailure) return { ok: false, error: this.loadFailure }
    const request = parsed.data
    try {
      if (executionActions.has(request.action)) await this.assertReady(request)
      return await this.dispatch(request)
    } catch (error) {
      if (
        error instanceof SkillMethodError &&
        'conversationId' in request &&
        request.action !== 'restartMethod'
      )
        this.reportBlockedMethod(request.conversationId)
      return {
        ok: false,
        error: userMessage(
          error,
          failureMessages[request.action] ??
            'The operation failed. Check the provider and the Project repository.'
        ),
        ...(error instanceof SendRefusedError ? { refusal: error.refusal } : {})
      }
    }
  }

  async codexExited(): Promise<void> {
    this.planning.codexExited()
    await Promise.all(this.context.sessions.all().map((session) => session.processStopped()))
  }

  /** Names what ends the running Turns, before their providers are stopped. */
  expectEnd(endedBy: TurnEnd): void {
    for (const session of this.context.sessions.all()) session.expectEnd(endedBy)
  }

  /** Stops everything that is running and waits until it is saved. */
  async flush(endedBy: TurnEnd = 'quit'): Promise<void> {
    const { sessions, diffs, dependencies } = this.context
    this.expectEnd(endedBy)
    await Promise.all(
      sessions
        .all()
        .map((session) => this.queue.hold(session.id, 'restarted', queueHoldMessages.restarted))
    )
    this.planning.cancelAll()
    await this.review.flush()
    await Promise.all(sessions.all().map((session) => session.stop(endedBy)))
    await this.queue.flush()
    await this.planning.flush()
    await Promise.all(sessions.all().map((session) => session.flush()))
    await diffs.flush()
    await this.savedVersions.flush()
    await dependencies.persistence.flush()
  }

  /** Waits until post-turn diffs and any in-progress version save have finished. */
  async settled(conversationId: string): Promise<void> {
    await this.context.diffs.settled(conversationId)
    const workItemId = this.context.sessions.get(conversationId)?.projection().workItemId
    if (workItemId) await this.savedVersions.settled(workItemId)
  }

  hasActiveTurn(projectId?: string): boolean {
    return this.context.sessions
      .all()
      .some((session) => (!projectId || session.projectId === projectId) && this.isBusy(session))
  }

  /** The active Turns that use no Run place. Runs describe themselves to the place they hold. */
  activeWork(): ActiveWork[] {
    const { sessions, dependencies } = this.context
    const ideas = dependencies.persistence.cachedState()?.ideas ?? []
    return sessions.all().flatMap((session) => {
      const work = this.planning.isStarting(session.id) ? null : session.ordinaryTurnWork()
      if (!work) return []
      const idea = ideas.find(({ conversationIds }) => conversationIds.includes(session.id))
      return [{ ...work, ideaId: work.ideaId ?? idea?.id ?? null }]
    })
  }

  pendingPermissions(): PendingPermission[] {
    return this.context.sessions.all().flatMap((session) => session.pendingPermissions())
  }

  projectDeleted(projectId: string): void {
    this.catalog.forget(projectId)
    for (const session of this.context.sessions.all())
      if (session.projectId === projectId) this.queue.conversationClosed(session.id)
    this.context.sessions.closeWhere((conversation) => conversation.projectId === projectId)
  }

  workItemDeleted(workItemId: string): void {
    for (const session of this.context.sessions.all())
      if (session.projection().workItemId === workItemId) this.queue.conversationClosed(session.id)
    this.context.sessions.closeWhere((conversation) => conversation.workItemId === workItemId)
  }

  /** Creates the record of an Idea discussion, which the caller saves together with the Idea. */
  newDiscussion(title: string, target?: ConversationModelTarget): ConversationRecord {
    const { sessions, models } = this.context
    if (target) models.require(target)
    return sessions.newRecord(title, target ?? models.discussion)
  }

  /** Opens a saved record and reads its skills again, because its directory may have changed. */
  async open(record: ConversationRecord): Promise<void> {
    await this.context.sessions.open(record)
    this.catalog.refresh(record.id)
  }

  /** Opens a saved record only if it is not already open. */
  async ensureOpen(record: ConversationRecord): Promise<void> {
    if (!this.context.sessions.get(record.id)) await this.open(record)
  }

  flushIdle(ids: string[], busyMessage: string): Promise<void> {
    return this.context.sessions.flushIdle(ids, busyMessage)
  }

  /** Saves what was said so far, also in Conversations that are working. */
  flushSaved(ids: string[]): Promise<void> {
    return this.context.sessions.flush(ids)
  }

  whileIdle<T>(ids: string[], busyMessage: string, operation: () => Promise<T>): Promise<T> {
    return this.context.sessions.whileIdle(ids, busyMessage, operation)
  }

  canRewind(
    conversationId: string,
    turnId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): ConversationRewindCheck {
    if (this.planning.isStarting(conversationId))
      return { ok: false, reason: 'Cannot rewind while Planning is starting.' }
    return this.context.sessions.canRewind(conversationId, turnId, options)
  }

  async rewind(
    conversationId: string,
    turnId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): Promise<ConversationEarlierAttemptRecord | null> {
    const check = this.canRewind(conversationId, turnId, options)
    if (!check.ok) throw new UserFacingError(check.reason)
    const { sessions, diffs } = this.context
    const session = sessions.require(conversationId)
    return sessions.change(
      conversationId,
      'Cannot rewind while the Conversation is changing.',
      async () => {
        await diffs.settled(conversationId)
        return session.rewind(turnId, options)
      }
    )
  }

  canRestoreAttempt(
    conversationId: string,
    attemptId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): ConversationRewindCheck {
    if (this.planning.isStarting(conversationId))
      return { ok: false, reason: 'Cannot restore an earlier attempt while Planning is starting.' }
    return this.context.sessions.canRestoreAttempt(conversationId, attemptId, options)
  }

  async restoreAttempt(
    conversationId: string,
    attemptId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): Promise<ConversationEarlierAttemptRecord[]> {
    const check = this.canRestoreAttempt(conversationId, attemptId, options)
    if (!check.ok) throw new UserFacingError(check.reason)
    const { sessions, diffs } = this.context
    const session = sessions.require(conversationId)
    return sessions.change(
      conversationId,
      'Cannot restore an earlier attempt while the Conversation is changing.',
      async () => {
        await diffs.settled(conversationId)
        return session.restoreAttempt(attemptId, options)
      }
    )
  }

  /**
   * Saves a change of what idle Conversations work on. They are opened again without the provider
   * sessions that belong to their previous context.
   */
  async changeContext(
    ids: string[],
    busyMessage: string,
    change: (state: PersistedAppState) => PersistedAppState,
    retainHistory?: (state: PersistedAppState) => boolean
  ): Promise<void> {
    await this.changeIdle(ids, busyMessage, (state) => {
      const keepHistory = retainHistory?.(state) ?? false
      const next = change(state)
      return {
        ...next,
        conversations: next.conversations.map((record) =>
          ids.includes(record.id) ? withoutProviderSession(record, keepHistory) : record
        )
      }
    })
  }

  /** Changes what an idle discussion may know from its next message on. */
  async changeDiscussionContext(
    id: string,
    context: DiscussionContext,
    keepMessages: boolean
  ): Promise<void> {
    await this.changeIdle(
      [id],
      'Wait for the current reply before changing the context.',
      (state) => ({
        ...state,
        conversations: state.conversations.map((record) =>
          record.id === id ? withDiscussionContext(record, context, keepMessages) : record
        )
      })
    )
  }

  /** Saves a change of idle Conversations and opens them again from their changed records. */
  private async changeIdle(
    ids: string[],
    busyMessage: string,
    change: (state: PersistedAppState) => PersistedAppState
  ): Promise<void> {
    const { sessions, store } = this.context
    await sessions.whileIdle(ids, busyMessage, async () => {
      let reopened: ConversationRecord[] = []
      await store.update((state) => {
        const next = change(state)
        reopened = next.conversations.filter(({ id }) => ids.includes(id))
        return next
      })
      for (const record of reopened) await this.open(record)
    })
  }

  private async dispatch(request: ConversationRequest): Promise<ConversationReply> {
    const { sessions } = this.context
    switch (request.action) {
      case 'readCapture':
        return {
          ok: true,
          files: await this.context.dependencies.persistence.captures.read(request.digest)
        }
      case 'listSkills':
        return this.listSkills(request)
      case 'readPreset':
      case 'selectPreset':
      case 'selectPresetSkill':
        return this.changePreset(request)
      case 'search':
        return {
          ok: true,
          matches: sessions.all().flatMap((session) => {
            const match = session.search(request.query, request.fuzzy)
            return match ? [{ id: session.id, ...match }] : []
          })
        }
      case 'list': {
        const conversations = sessions.recent(request.projectId)
        return { ok: true, conversations }
      }
      case 'read':
        return this.read(request)
      case 'readAttachment':
        return this.readAttachment(request)
      case 'gitContext':
        return this.gitContext(request)
      case 'retrySummary':
        return this.retrySummary(request)
      case 'startPlanning':
        return this.planning.start(request)
      case 'promote':
        return this.planning.promote(request.conversationId, request.turnId)
      case 'acceptPlan':
        return this.implementation.acceptPlan(
          request.conversationId,
          request.proposalId,
          request.target
        )
      case 'retryPlanning':
        return this.planning.retry(request.conversationId, request.expectedTurnId)
      case 'retryImplementation':
        return this.implementation.retry(
          request.conversationId,
          request.expectedTurnId,
          request.permission
        )
      case 'implementationChanges':
        return this.implementation.changes(request.conversationId)
      case 'implementationStatus':
        return this.implementation.status(request.conversationId)
      case 'returnToWorkItemBranch':
        return this.implementation.returnToBranch(request.conversationId)
      case 'saveVersion':
        return {
          ok: true,
          ...(await this.savedVersions.save({
            conversationId: request.conversationId,
            trigger: 'user'
          }))
        }
      case 'goBackStatus':
        return { ok: true, blocked: await this.restoreVersion.blocked(request.conversationId) }
      case 'previewGoBack':
        return {
          ok: true,
          preview: await this.restoreVersion.preview(request.conversationId, request.target)
        }
      case 'goBack':
        return {
          ok: true,
          ...(await this.restoreVersion.goBack(request.conversationId, request.target))
        }
      case 'finishGoBack':
        await this.restoreVersion.finish(request.conversationId)
        return { ok: true }
      case 'finishImplementation':
        return this.implementation.finish(request.conversationId, request.target)
      case 'applyReviewChanges':
        return this.implementation.applyReviewChanges(request.conversationId, request.prompt)
      case 'generateReviewChanges':
        return this.review.generateChanges(request.conversationId)
      case 'cancelReviewChanges':
        this.review.cancelChanges(request.conversationId)
        return { ok: true }
      case 'finalizeReview':
        return this.review.finalize(request.conversationId, 'pullRequest')
      case 'completeReview':
        return this.review.finalize(request.conversationId, 'merge')
      case 'retryReview':
        return this.review.retry(request.conversationId, request.expectedTurnId)
      case 'restartMethod':
        return this.restartMethod(request.conversationId, request.expectedTurnId)
      case 'send':
        return this.turns.send(request, (session, sendRequest, refused) =>
          this.queue.enqueue(session, sendRequest, refused)
        )
      case 'removeQueuedMessage':
        return this.queue.remove(sessions.require(request.conversationId), request.messageId)
      case 'resumeQueue':
        return this.queue.resume(sessions.require(request.conversationId), {
          confirmReopenImplementation: request.confirmReopenImplementation
        })
      case 'delete':
        return this.delete(sessions.require(request.conversationId))
      default:
        return this.changeSession(sessions.require(request.conversationId), request)
    }
  }

  /** Requests that change one open Conversation and answer with its new state. */
  private async changeSession(
    session: RuntimeConversation,
    request: RequestFor<
      | 'archive'
      | 'restore'
      | 'rename'
      | 'respondToPermission'
      | 'selectPermission'
      | 'selectTarget'
      | 'stop'
    >
  ): Promise<OpenConversationReply> {
    switch (request.action) {
      case 'rename':
        await session.rename(request.title)
        break
      case 'archive':
        await this.archive(session)
        break
      case 'restore':
        await session.setArchived(false)
        break
      case 'respondToPermission':
        await session.respondToPermission(request.activityId, request.decision)
        break
      case 'selectPermission':
        await this.selectPermission(session, request.permission)
        break
      case 'selectTarget':
        await this.selectTarget(session, request.target)
        break
      case 'stop':
        await this.queue.hold(session.id, 'stopped', queueHoldMessages.stopped)
        this.review.cancel(session.id)
        this.planning.cancel(session.id)
        await session.stop('user')
        break
    }
    return this.context.sessions.reply(session)
  }

  private async restore(state: PersistedAppState): Promise<void> {
    const { sessions, store, dependencies } = this.context
    const workItemIds = new Set(state.workItems.map(({ id }) => id))
    const projectIds = new Set(state.projects.map(({ id }) => id))
    const isOrphan = ({ workItemId }: { workItemId: string | null }): boolean =>
      workItemId !== null && !workItemIds.has(workItemId)

    const interruptedRunIds = new Set(
      state.conversations.flatMap(({ turns }) => {
        const turn = turns.at(-1)
        return turn?.runId && isConversationTurnActive(turn) ? [turn.runId] : []
      })
    )

    const orphanIds = new Set<string>()
    const recoveredById = new Map<string, ConversationRecord>()
    const planningConversationsByWorkItem = new Map<
      string,
      ReturnType<RuntimeConversation['projection']>[]
    >([])

    for (const record of state.conversations) {
      if (isConversationTurnActive(record.turns.at(-1)))
        await removeContextFile(record.id).catch(reportUnexpectedError)
      if (isOrphan(record)) {
        orphanIds.add(record.id)
        continue
      }
      if (record.projectId && !projectIds.has(record.projectId)) continue
      const recovered = recoverRecord(record)
      const session = sessions.add(sessions.create(recovered.projectId, recovered))
      if (recovered !== record) recoveredById.set(record.id, recovered)
      if (recovered.workItemId) {
        const list = planningConversationsByWorkItem.get(recovered.workItemId) ?? []
        list.push(session.projection())
        planningConversationsByWorkItem.set(recovered.workItemId, list)
      }
    }

    const finishedAt = new Date().toISOString()
    let workItemsChanged = false
    const updatedWorkItems = new Map<string, PersistedAppState['workItems'][number]>()
    for (const item of state.workItems) {
      let next = item
      const itemConversations = planningConversationsByWorkItem.get(item.id)
      if (itemConversations) {
        for (const conversation of itemConversations) {
          next = this.planning.applyPlanToWorkItem(next, conversation)
        }
      }
      next = recoverInterruptedWorkItem(next, interruptedRunIds, finishedAt)
      next = this.planning.recoverInterruptedWorkItem(next)
      if (next !== item) {
        workItemsChanged = true
        updatedWorkItems.set(item.id, next)
      }
    }

    const conversationsChanged = orphanIds.size > 0 || recoveredById.size > 0
    if (conversationsChanged || workItemsChanged) {
      await store.update((current) => ({
        ...current,
        conversations: conversationsChanged
          ? current.conversations
              .filter(({ id }) => !orphanIds.has(id))
              .map((record) => recoveredById.get(record.id) ?? record)
          : current.conversations,
        workItems: workItemsChanged
          ? current.workItems.map((item) => updatedWorkItems.get(item.id) ?? item)
          : current.workItems
      }))
    }

    for (const id of orphanIds)
      void dependencies.persistence.deleteAttachments(id).catch(reportUnexpectedError)
  }

  /** Refuses to work on a Work Item whose linked task or prerequisites are not in place. */
  private async assertReady(request: ConversationRequest): Promise<void> {
    const workItemId =
      'workItemId' in request
        ? request.workItemId
        : 'conversationId' in request
          ? this.context.sessions.get(request.conversationId)?.projection().workItemId
          : null
    if (workItemId) await this.context.dependencies.prepareWorkItemForExecution(workItemId)
  }

  private reportBlockedMethod(conversationId: string): void {
    const { methods, sessions } = this.context
    methods.block(conversationId)
    const session = sessions.get(conversationId)
    if (session) void sessions.announce(session).catch(reportUnexpectedError)
  }

  private isBusy(session: RuntimeConversation): boolean {
    return (
      session.active ||
      this.planning.isStarting(session.id) ||
      this.review.isStarting(session.id) ||
      this.context.sessions.isChanging(session.id)
    )
  }

  /** Whether an unfinished Run still depends on this Conversation. */
  private async hasOpenRun(session: RuntimeConversation): Promise<boolean> {
    const { implementationRun, reviewRun } = await this.context.sessions.describe(
      session.projection()
    )
    const status = (reviewRun ?? implementationRun)?.status
    return status === 'starting' || status === 'active' || status === 'paused'
  }

  private async announceMethods(projectId: string): Promise<void> {
    await this.context.sessions.announceWhere(
      (conversation) =>
        conversation.projectId === projectId &&
        !!conversation.workItemId &&
        (conversation.purpose === 'planning' || conversation.purpose === 'implementation')
    )
  }

  private async changePreset(
    request: PresetRequest
  ): Promise<ConversationReply<PresetRequest['action']>> {
    const reply = await this.presets.request(request)
    if (request.action !== 'readPreset') await this.announceMethods(request.projectId)
    return reply
  }

  private async listSkills(
    request: RequestFor<'listSkills'>
  ): Promise<ConversationReply<'listSkills'>> {
    const [scopeId, target] =
      'conversationId' in request
        ? [
            request.conversationId,
            this.context.sessions.require(request.conversationId).projection().target
          ]
        : [request.projectId, request.target]
    const skills = publicSkills(await this.catalog.load(scopeId, target))
    return { ok: true, skills }
  }

  private async read(request: RequestFor<'read'>): Promise<ConversationReply<'read'>> {
    const { sessions } = this.context
    const conversation =
      'projectId' in request
        ? sessions.get(sessions.recent(request.projectId)[0]?.id)?.projection()
        : sessions.get(request.conversationId)?.projection()
    if (!conversation) return { ok: true, conversation: null }
    void this.citations.recover(conversation)
    return {
      ok: true,
      conversation: await sessions.describe(conversation)
    }
  }

  private async readAttachment({
    conversationId,
    turnId,
    index
  }: RequestFor<'readAttachment'>): Promise<ConversationReply<'readAttachment'>> {
    const { sessions, dependencies } = this.context
    const conversation = sessions.get(conversationId)?.projection()
    const owner = conversation && findAttachmentOwner(conversation, turnId)
    const name = owner?.attachmentNames?.[index]
    if (!name) throw new UserFacingError('Attachment is unavailable.')
    const data = await dependencies.persistence.readAttachment(conversationId, turnId, index)
    return {
      ok: true,
      attachment: { name, mimeType: owner?.attachmentMimeTypes?.[index] ?? '', data }
    }
  }

  private async gitContext({
    projectId,
    workItemId
  }: RequestFor<'gitContext'>): Promise<ConversationReply<'gitContext'>> {
    const { store, dependencies } = this.context
    const item = workItemId ? await store.item(workItemId) : undefined
    if (item && item.projectId !== projectId) throw new UserFacingError('Work Item was not found.')
    const cwd = item?.workspace
      ? await dependencies.workItemDirectory(item.id)
      : await dependencies.executionDirectory(projectId)
    return { ok: true, gitContext: await describeBranches(cwd, item) }
  }

  private async retrySummary(
    request: RequestFor<'retrySummary'>
  ): Promise<ConversationReply<'retrySummary'>> {
    const session = this.context.sessions.require(request.conversationId)
    return {
      ok: true,
      summary: await buildRetrySummary(this.context, session, request.mode, this.isBusy(session))
    }
  }

  private async restartMethod(
    conversationId: string,
    expectedTurnId?: string | null
  ): Promise<OpenConversationReply> {
    const { sessions, diffs } = this.context
    const busyMessage = 'Wait for the current Turn before restarting its method.'
    const session = sessions.get(conversationId)
    if (!session || this.isBusy(session)) throw new SkillMethodError(busyMessage)
    return sessions.change(conversationId, busyMessage, async () => {
      await diffs.settled(conversationId)
      const currentTurnId = session.projection().turns.at(-1)?.id ?? null
      if (expectedTurnId !== undefined && currentTurnId !== expectedTurnId)
        throw new SkillMethodError('This step already changed in another window.')
      const { workItemId, purpose } = session.projection()
      if (!workItemId) throw new SkillMethodError('Only Work Item methods can be restarted here.')
      await this.savedVersions.settled(workItemId)
      return purpose === 'planning'
        ? this.planning.restart(session, workItemId)
        : this.implementation.restart(session, workItemId)
    })
  }

  private async selectPermission(
    session: RuntimeConversation,
    permission: ConversationPermission
  ): Promise<void> {
    const conversation = session.projection()
    if (conversation.sourceIdeaId || (await this.context.directories.ideaFor(session.id)))
      throw new UserFacingError('Idea discussions are read-only.')
    if (conversation.workItemId && isPlanningConversation(conversation))
      throw new UserFacingError('Planning is read-only.')
    if (conversation.purpose === 'implementation' && permission === 'restricted')
      throw new UserFacingError('Implementation requires write permission.')
    if (conversation.purpose === 'review' && permission === 'restricted')
      throw new UserFacingError('Review requires workspace-write access.')
    await session.selectPermission(permission)
  }

  private async selectTarget(
    session: RuntimeConversation,
    target: ConversationModelTarget
  ): Promise<void> {
    if (session.projection().purpose === 'review')
      throw new UserFacingError('Review retains its original Model Target.')
    this.planning.assertNotStarting(session.id)
    if (await this.hasOpenRun(session))
      throw new UserFacingError('Model Target cannot change during an active Run.')
    this.context.models.require(target)
    await session.selectTarget(target)
  }

  private async archive(session: RuntimeConversation): Promise<void> {
    if (await this.context.directories.ideaFor(session.id))
      throw new UserFacingError('Archive the Idea instead. Its Conversations follow it.')
    const blocked =
      archiveBlockedReason(session.summary()) ??
      (this.isBusy(session) ? conversationWorkingMessage : null)
    if (blocked) throw new UserFacingError(blocked)
    await session.setArchived(true)
  }

  private async delete(session: RuntimeConversation): Promise<ConversationReply<'delete'>> {
    if (await this.context.directories.ideaFor(session.id))
      throw new UserFacingError('Archive the Idea to retain its Conversation evidence.')
    if (this.isBusy(session)) throw new UserFacingError('Active Conversations cannot be deleted.')
    if (await this.hasOpenRun(session))
      throw new UserFacingError('Finish the active Run before deleting this Conversation.')
    this.queue.conversationClosed(session.id)
    await this.context.sessions.delete(session.id)
    return { ok: true }
  }
}
