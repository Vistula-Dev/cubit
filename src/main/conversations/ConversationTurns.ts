import { randomUUID } from 'node:crypto'
import { latestTimelineEntry } from '../../shared/workItems/workItemTimeline.ts'
import {
  getAttachmentPolicy,
  attachmentsIssue,
  type AttachmentPolicy
} from '../../shared/attachmentPolicy.ts'
import {
  retryableTurn,
  queueHoldMessages,
  type Conversation,
  type ConversationAttachment,
  type ConversationPermission,
  type OpenConversationReply,
  type ConversationRequest,
  type QueuedMessage
} from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import { canContinuePlanning } from '../../shared/workItems/planning.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import {
  emptySkillMethod,
  type InstalledSkill,
  type SkillMethod
} from '../../shared/skillMethods.ts'
import { observeResearch } from '../ideas/researchBaseline.ts'
import { ideaConversationContext } from './prompts/ideaConversationPrompt.ts'
import type { ConversationMethods } from './ConversationMethods.ts'
import { continuationTurns } from './continuationRecords.ts'
import { implementationConversationInstructions } from './prompts/implementationConversationPrompt.ts'
import { planningConversationInstructions } from './prompts/planningConversationPrompt.ts'
import type { SteerOutcome } from '../providers/AgentRuntimeProcess.ts'
import { currentBranch, git } from '../repository/git.ts'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import type { PreparedQueuedMessage, QueuedStartValidation } from './MessageQueue.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import { SkillMethodError } from './skills/SkillMethodError.ts'
import type { CheckoutUse } from './CheckoutGuard.ts'
import { readBranch, startOnBranch } from './turnBranch.ts'
import type { TurnRequest } from './TurnRequest.ts'
import type { PlanningWorkflow } from './workflows/PlanningWorkflow.ts'
import type { ReviewWorkflow } from './workflows/ReviewWorkflow.ts'
import { implementationContinuity, planningContinuity } from './workflows/stageContinuity.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }> & { retryOf?: string }

/** What a message continues: an Idea, a Run, the plan of a Work Item, or a plain chat. */
type TurnSubject =
  | { kind: 'idea'; run?: undefined; item?: undefined; idea: Idea }
  | { kind: 'run'; run: Run; item: WorkItemData }
  | { kind: 'planning'; run?: undefined; item: WorkItemData }
  | { kind: 'chat'; run?: undefined; item?: undefined }

/** A message whose model, access and attachments were accepted. */
interface PreparedMessage {
  request: SendRequest
  subject: TurnSubject
  permission: ConversationPermission
  contextTokens: number | null | undefined
  attachmentPolicy: AttachmentPolicy
  rememberPermission: boolean
}

interface PreparedMethod {
  /** The skills that the message names. */
  direct: InstalledSkill[]
  options: ReturnType<ConversationMethods['turnOptions']>
}

interface TurnPlace {
  cwd: string
  /** The files before a Turn that may change them. */
  before: string | null
  method: PreparedMethod
  /** Removes the directory if it was only created for this Turn. */
  discard?: () => Promise<void>
}

/** Sends the messages that a user writes in a Conversation. */
export class ConversationTurns {
  private readonly context: WorkflowContext
  private readonly planning: PlanningWorkflow
  private readonly review: ReviewWorkflow

  constructor(
    context: WorkflowContext,
    workflows: {
      planning: PlanningWorkflow
      review: ReviewWorkflow
    }
  ) {
    this.context = context
    this.planning = workflows.planning
    this.review = workflows.review
  }

  async send(
    request: SendRequest,
    enqueue?: (
      session: RuntimeConversation,
      request: SendRequest,
      refused?: Exclude<SteerOutcome, 'accepted'>
    ) => Promise<OpenConversationReply>
  ): Promise<OpenConversationReply> {
    const { sessions } = this.context
    const session =
      'conversationId' in request
        ? sessions.require(request.conversationId)
        : sessions.create(request.projectId, undefined, request.target, request.newConversationId)
    if ('projectId' in request && sessions.get(session.id))
      throw new UserFacingError('This Conversation already exists.')
    const busy =
      session.active ||
      this.planning.isStarting(session.id) ||
      this.review.isStarting(session.id) ||
      session.projection().queuedMessages[0]?.holdReason === null
    if (busy) {
      if (!enqueue) throw new UserFacingError('A Conversation Turn is already active.')
      // Without an active Turn only preparation or the queue is busy, which takes no messages.
      const steer = 'conversationId' in request && request.steer && session.active
      const outcome = steer ? await this.steer(session, request) : undefined
      if (outcome === 'accepted') return sessions.reply(session)
      return enqueue(session, request, outcome)
    }
    return this.dispatchTurn(session, request)
  }

  async retry({
    conversationId,
    turnId,
    confirmChanges,
    ...options
  }: Extract<ConversationRequest, { action: 'retryTurn' }>): Promise<OpenConversationReply> {
    const { sessions, diffs, dependencies } = this.context
    const session = sessions.require(conversationId)
    if (retryableTurn(session.projection())?.id !== turnId)
      throw new UserFacingError('This Turn can no longer be retried.')
    return sessions.retry(session, turnId, async () => {
      await diffs.settled(conversationId)
      const conversation = session.projection()
      const turn = retryableTurn(conversation)
      if (!turn || turn.id !== turnId || conversation.queuedMessages[0]?.holdReason === null)
        throw new UserFacingError('This Turn can no longer be retried.')
      if (turn.diff !== '' && confirmChanges !== (turn.diff === undefined ? 'unknown' : 'changed'))
        throw new UserFacingError('Confirm the existing file changes before trying again.')
      const attachments = await Promise.all(
        turn.attachmentNames.map(async (name, index) => {
          try {
            const data = await dependencies.persistence.readAttachment(
              conversationId,
              turnId,
              index
            )
            return { name, mimeType: turn.attachmentMimeTypes[index] ?? '', data }
          } catch {
            throw new UserFacingError(`Could not read ${name}. Nothing was sent.`)
          }
        })
      )
      const request: SendRequest = {
        ...options,
        action: 'send',
        conversationId,
        retryOf: turnId,
        prompt: turn.prompt,
        context: turn.messages[0]?.context,
        attachments
      }
      const subject = await this.subject(conversation, request)
      await this.sendTurn(session, request, subject, true)
      return sessions.reply(session)
    })
  }

  /** Offers a message to the running Turn, whose branch, access and method it uses. */
  private async steer(session: RuntimeConversation, request: SendRequest): Promise<SteerOutcome> {
    const { methods, dependencies } = this.context
    const { prompt, context, attachments } = request
    const turn = session.projection().turns.at(-1)
    const cwd = session.turnDirectory
    if (!turn || !cwd) return 'turnEnded'
    const { attachmentPolicy } = await this.prepareQueued(session, {
      ...request,
      permission: undefined,
      branch: undefined
    })
    const readSkills = methods.skillsReader(session, cwd)
    const skills = await methods.mentioned(prompt, readSkills)
    // Checks the packages, and that a Stage keeps to the method that its attempt began with.
    if (skills.length)
      await methods.prepare(session, {
        cwd,
        direct: skills,
        readSkills,
        slot: null,
        pinned: turn.method?.slot ? turn.method : undefined
      })
    const id = randomUUID()
    let outcome: SteerOutcome | undefined
    try {
      outcome = await session.steer({
        id,
        turnId: turn.id,
        prompt,
        skills,
        context,
        attachments,
        attachmentPolicy
      })
      return outcome
    } finally {
      if (outcome !== 'accepted' && attachments?.length)
        await dependencies.persistence
          .deleteTurnAttachments(session.id, id)
          .catch(reportUnexpectedError)
    }
  }

  /** Validates a message being queued and records its permission, checkout, and branch. */
  async prepareQueued(
    session: RuntimeConversation,
    request: SendRequest
  ): Promise<PreparedQueuedMessage> {
    const { sessions, store, directories, models, dependencies } = this.context
    const conversation = await sessions.describe(session.projection())
    if (conversation.sourceIdeaId)
      throw new SkillMethodError(
        'Generation method history is read-only. Continue the original Idea Conversation.'
      )
    const idea = await directories.ideaFor(conversation.id)
    let permission: ConversationPermission
    let checkout: string
    let target = conversation.target
    if (idea) {
      if (idea.archived) throw new UserFacingError('Reopen this Idea before continuing discovery.')
      if (request.branch)
        throw new UserFacingError('Idea discovery uses the attached Project checkout read-only.')
      permission = 'restricted'
      checkout = await directories.forConversation(conversation)
    } else if (conversation.purpose === 'review') {
      const { reviewRun: run, workItemId } = conversation
      const starting = this.review.isStarting(session.id)
      if (!workItemId || !run || (!starting && conversation.turns.at(-1)?.runId !== run.id))
        throw new UserFacingError('Retry Review before continuing.')
      const item = await store.item(workItemId)
      if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
        throw new UserFacingError('Accept implementation before continuing Review.')
      permission = request.permission ?? conversation.permission ?? 'allowAll'
      if (permission === 'restricted')
        throw new UserFacingError('Review requires workspace-write access.')
      if (request.branch && request.branch !== item.workspace?.branch)
        throw new UserFacingError('Review must stay on the Work Item branch.')
      checkout = await dependencies.workItemDirectory(workItemId)
      target = run.profile.target
    } else if (conversation.purpose === 'implementation') {
      const { implementationRun: run, workItemId } = conversation
      if (!run || !workItemId) throw new UserFacingError('Implementation is unavailable.')
      permission = request.permission ?? conversation.permission ?? 'allowAll'
      if (permission === 'restricted')
        throw new UserFacingError('Implementation requires write permission.')
      if (conversation.turns.at(-1)?.runId !== run.id)
        throw new UserFacingError('Implementation Run cannot be continued from this Conversation.')
      checkout = await dependencies.workItemDirectory(workItemId)
      target = run.profile.target
    } else if (conversation.workItemId) {
      const item = await store.item(conversation.workItemId)
      if (!canContinuePlanning(item))
        throw new UserFacingError(
          'Start planning from the Work Item to generate a difficulty estimate.'
        )
      permission = 'restricted'
      checkout = await directories.forConversation(conversation)
    } else {
      permission = request.permission ?? conversation.permission ?? 'restricted'
      checkout = await directories.forConversation(conversation)
    }

    const available = target
      ? models.require(
          target,
          'The selected Model Target is unavailable. Retry or choose another target.'
        )
      : undefined
    const attachmentPolicy = getAttachmentPolicy(available?.capabilities)
    const attachmentProblem = attachmentsIssue(
      (request.attachments ?? []).map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      attachmentPolicy
    )
    if (attachmentProblem) throw new UserFacingError(attachmentProblem)

    const checkoutBranch = idea ? null : await tryCurrentBranch(checkout)
    const branch = idea ? null : (request.branch ?? checkoutBranch)
    return {
      permission,
      checkout,
      branch,
      checkoutBranch,
      confirmUnownedBranch: request.confirmUnownedBranch ?? false,
      attachmentPolicy,
      // A Conversation without a target works on Codex.
      providerId: target?.providerId ?? 'codex'
    }
  }

  /** Re-checks access, branch, checkout, and accepted Implementation before starting a queued message. */
  async validateQueuedStart(
    session: RuntimeConversation,
    message: QueuedMessage,
    options: { confirmReopenImplementation?: boolean }
  ): Promise<QueuedStartValidation> {
    const { sessions, store, directories, models, dependencies } = this.context
    const conversation = await sessions.describe(session.projection())
    if (conversation.sourceIdeaId)
      return {
        ok: false,
        reason: 'accessChanged',
        detail: 'Generation method history is read-only.'
      }

    const idea = await directories.ideaFor(conversation.id)
    let expectedCheckout: string
    let target = conversation.target
    if (idea) {
      if (idea.archived)
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Reopen this Idea before continuing discovery.'
        }
      if (message.permission !== 'restricted')
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Idea discovery is read-only.'
        }
      if (message.branch)
        return {
          ok: false,
          reason: 'branchChanged',
          detail: 'Idea discovery uses the attached Project checkout read-only.'
        }
      expectedCheckout = await directories.forConversation(conversation)
    } else if (conversation.purpose === 'implementation') {
      const { implementationRun: run, workItemId } = conversation
      if (!run || !workItemId)
        return { ok: false, reason: 'accessChanged', detail: 'Implementation is unavailable.' }
      if (run.status === 'completed' && !options.confirmReopenImplementation)
        return {
          ok: false,
          reason: 'implementationAccepted',
          detail: queueHoldMessages.implementationAccepted
        }
      if (message.permission === 'restricted')
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Implementation requires write permission.'
        }
      if (conversation.turns.at(-1)?.runId !== run.id)
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Implementation Run cannot be continued from this Conversation.'
        }
      expectedCheckout = await dependencies.workItemDirectory(workItemId)
      target = run.profile.target
    } else if (conversation.purpose === 'review') {
      const { reviewRun: run, workItemId } = conversation
      if (!workItemId || !run || conversation.turns.at(-1)?.runId !== run.id)
        return { ok: false, reason: 'accessChanged', detail: 'Retry Review before continuing.' }
      const item = await store.item(workItemId)
      if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Accept implementation before continuing Review.'
        }
      if (message.permission === 'restricted')
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Review requires workspace-write access.'
        }
      if (message.branch && message.branch !== item.workspace?.branch)
        return {
          ok: false,
          reason: 'branchChanged',
          detail: 'Review must stay on the Work Item branch.'
        }
      expectedCheckout = await dependencies.workItemDirectory(workItemId)
      target = run.profile.target
    } else if (conversation.workItemId) {
      const item = await store.item(conversation.workItemId)
      if (!canContinuePlanning(item))
        return {
          ok: false,
          reason: 'accessChanged',
          detail: 'Start planning from the Work Item before continuing.'
        }
      if (message.permission !== 'restricted')
        return { ok: false, reason: 'accessChanged', detail: 'Planning is read-only.' }
      expectedCheckout = await directories.forConversation(conversation)
    } else {
      expectedCheckout = await directories.forConversation(conversation)
    }

    if (message.checkout && expectedCheckout !== message.checkout)
      return {
        ok: false,
        reason: 'checkoutChanged',
        detail: 'Checkout changed since this message was queued.'
      }

    if (!idea && (message.branch || message.checkoutBranch)) {
      const liveBranch = await tryCurrentBranch(expectedCheckout)
      if (message.permission !== 'restricted') {
        const expectedBranch = message.branch ?? message.checkoutBranch
        if (expectedBranch && liveBranch && liveBranch !== expectedBranch)
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch changed from ${expectedBranch} to ${liveBranch}.`
          }
        if (expectedBranch && !liveBranch && message.checkoutBranch)
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch ${expectedBranch} is no longer available.`
          }
      } else {
        if (message.checkoutBranch && liveBranch && liveBranch !== message.checkoutBranch)
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch changed from ${message.checkoutBranch} to ${liveBranch}.`
          }
        if (
          message.branch &&
          message.branch !== liveBranch &&
          !(await branchExists(expectedCheckout, message.branch))
        )
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch ${message.branch} is no longer available.`
          }
      }
    }

    if (target && !models.find(target))
      return {
        ok: false,
        reason: 'failed',
        detail: 'The selected Model Target is unavailable.'
      }

    return { ok: true }
  }

  /** Starts a previously validated queued message as the next Turn. */
  async sendQueued(
    session: RuntimeConversation,
    message: QueuedMessage,
    attachments: ConversationAttachment[]
  ): Promise<void> {
    const request: SendRequest = {
      action: 'send',
      conversationId: session.id,
      prompt: message.prompt,
      permission: message.permission,
      ...(message.branch ? { branch: message.branch } : {}),
      confirmUnownedBranch: message.confirmUnownedBranch,
      ...(attachments.length ? { attachments } : {}),
      ...(message.context?.length ? { context: message.context } : {})
    }
    await this.dispatchTurn(session, request, { rememberPermission: false })
  }

  private async dispatchTurn(
    session: RuntimeConversation,
    request: SendRequest,
    { rememberPermission = true } = {}
  ): Promise<OpenConversationReply> {
    const { sessions, diffs, savedVersions } = this.context
    return sessions.change(
      session.id,
      'Implementation Run is changing. Retry this action.',
      async () => {
        await diffs.settled(session.id)
        const conversation = session.projection()
        if (conversation.workItemId) await savedVersions.settled(conversation.workItemId)
        if (conversation.sourceIdeaId)
          throw new SkillMethodError(
            'Generation method history is read-only. Continue the original Idea Conversation.'
          )
        if (conversation.purpose === 'review')
          return this.review.followUp(session, request, rememberPermission)
        const subject = await this.subject(conversation, request)
        await this.sendTurn(session, request, subject, rememberPermission)
        return sessions.reply(session)
      }
    )
  }

  private async subject(conversation: Conversation, request: SendRequest): Promise<TurnSubject> {
    const { sessions, store, directories } = this.context
    const idea = await directories.ideaFor(conversation.id)
    if (idea) {
      if (idea.archived) throw new UserFacingError('Reopen this Idea before continuing discovery.')
      if (request.branch)
        throw new UserFacingError('Idea discovery uses the attached Project checkout read-only.')
      return { kind: 'idea', idea }
    }
    if (conversation.purpose === 'implementation') {
      const { implementationRun: run } = await sessions.describe(conversation)
      if (!run || !conversation.workItemId)
        throw new UserFacingError('Implementation is unavailable.')
      if ((request.permission ?? conversation.permission) === 'restricted')
        throw new UserFacingError('Implementation requires write permission.')
      if (conversation.turns.at(-1)?.runId !== run.id)
        throw new UserFacingError('Implementation Run cannot be continued from this Conversation.')
      return { kind: 'run', run, item: await store.item(conversation.workItemId) }
    }
    this.planning.assertNotStarting(conversation.id)
    if (!conversation.workItemId) return { kind: 'chat' }
    const item = await store.item(conversation.workItemId)
    if (!canContinuePlanning(item))
      throw new UserFacingError(
        'Start planning from the Work Item to generate a difficulty estimate.'
      )
    return { kind: 'planning', item }
  }

  private async sendTurn(
    session: RuntimeConversation,
    request: SendRequest,
    subject: TurnSubject,
    rememberPermission: boolean
  ): Promise<void> {
    const { directories, models, checkouts } = this.context
    const conversation = session.projection()
    const { run } = subject
    const target = run?.profile.target ?? conversation.target
    const available = target
      ? models.require(
          target,
          'The selected Model Target is unavailable. Retry or choose another target.'
        )
      : undefined
    const attachmentPolicy = getAttachmentPolicy(available?.capabilities)
    const attachmentProblem = attachmentsIssue(
      (request.attachments ?? []).map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      attachmentPolicy
    )
    if (attachmentProblem) throw new UserFacingError(attachmentProblem)
    const checkout =
      subject.kind === 'run'
        ? await directories.forWorkItemMessage(subject.item.id, request.checkoutBranch)
        : await directories.forConversation(conversation)
    const permission = turnPermission(subject, conversation, request)
    const prepared = {
      request,
      subject,
      permission,
      contextTokens:
        available?.capabilities?.configuredContextTokens ??
        available?.capabilities?.maxContextTokens,
      attachmentPolicy,
      rememberPermission
    }
    const assertOpen = this.openSession(session)
    if (permission !== 'restricted') {
      await checkouts.use(checkout, session, 'write', (use) =>
        this.writeInCheckout(session, checkout, { ...use, assertOpen }, prepared)
      )
      return
    }
    const { cwd, discard } = await readBranch(checkout, request.branch)
    await checkouts
      .use(cwd, session, 'read', async () => {
        assertOpen()
        const method = await this.prepareMethod(session, prepared, cwd)
        await this.startTurn(session, prepared, { cwd, before: null, method, discard })
      })
      .catch(async (error) => {
        await discard().catch(reportUnexpectedError)
        throw error
      })
  }

  /** Starts a Turn that may change files, once nothing can refuse it but its provider. */
  private async writeInCheckout(
    session: RuntimeConversation,
    cwd: string,
    { assertOpen, ...use }: CheckoutUse & { assertOpen: () => void },
    prepared: PreparedMessage
  ): Promise<void> {
    const { store, dependencies } = this.context
    const { request, subject } = prepared
    let method: PreparedMethod | undefined
    await startOnBranch(
      store,
      {
        cwd,
        branch: request.branch,
        seenBranch: request.checkoutBranch,
        confirmed: request.confirmUnownedBranch ?? false,
        item: subject.item
      },
      use,
      async (switching) => {
        if (subject.kind === 'run' && !switching)
          await dependencies.workItemDirectory(subject.item.id)
        // The method of a Run is on its own branch, and can be missing on the one it returns from.
        const returning = switching && request.branch === subject.item?.workspace?.branch
        const checked = returning ? undefined : await this.prepareMethod(session, prepared, cwd)
        // The other branch can hold other versions of the skills, which are read once it is there.
        if (!switching) method = checked
        assertOpen()
      },
      async (before) => {
        method ??= await this.prepareMethod(session, prepared, cwd)
        assertOpen()
        await this.startTurn(session, prepared, { cwd, before, method })
      }
    )
  }

  /** Makes a check that a Conversation which was already open has not been deleted since. */
  private openSession(session: RuntimeConversation): () => void {
    const { sessions } = this.context
    const isKnown = sessions.get(session.id) === session
    return () => {
      if (isKnown && sessions.get(session.id) !== session)
        throw new UserFacingError('Conversation was deleted before the Turn could start.')
    }
  }

  private async prepareMethod(
    session: RuntimeConversation,
    { request, subject }: PreparedMessage,
    cwd: string
  ): Promise<PreparedMethod> {
    const { methods } = this.context
    const readSkills = methods.skillsReader(session, cwd)
    const direct = await methods.mentioned(request.prompt, readSkills)
    const method = await methods.prepare(session, {
      cwd,
      direct,
      readSkills,
      slot: subject.kind === 'planning' ? 'planning' : subject.kind === 'idea' ? 'discovery' : null,
      pinned: pinnedMethod(subject, session.projection())
    })
    return { direct, options: methods.turnOptions(session, method, readSkills) }
  }

  private async startTurn(
    session: RuntimeConversation,
    prepared: PreparedMessage,
    { cwd, before, method, discard = async () => {} }: TurnPlace
  ): Promise<void> {
    const { sessions, runs, diffs, dependencies } = this.context
    const { request, subject, permission, contextTokens, attachmentPolicy } = prepared
    const conversation = session.projection()
    const { run, item } = subject
    sessions.add(session)
    const research =
      subject.kind === 'idea' && subject.idea.projectId
        ? await observeResearch(subject.idea.projectId, cwd)
        : null
    const turn: Parameters<typeof session.send>[0] = {
      retryOf: request.retryOf,
      prompt: request.prompt,
      cwd,
      connect: dependencies.connect,
      permission,
      rememberPermission:
        prepared.rememberPermission && (subject.kind === 'chat' || subject.kind === 'run'),
      skills: method.direct,
      ...(run ? { run: { id: run.id, target: run.profile.target } } : {}),
      ...method.options,
      executionInput: run ? run.executionInput : item?.executionInput,
      ...(await this.discussionContext(subject, conversation, cwd, request.branch, contextTokens)),
      ...(subject.kind === 'idea' ? { researchBaseline: research?.baseline ?? null } : {}),
      contextTokens,
      planningIsAbsurd:
        !!item &&
        latestTimelineEntry(item.timeline, 'planning_started')?.payload.difficulty === 'absurd',
      context: request.context,
      attachments: request.attachments,
      attachmentPolicy
    }
    if (subject.kind === 'run')
      await runs.continue(session, subject.item.id, subject.run, () => {
        const { id, profile } = subject.run
        runs.describe(id, () => session.work('implementing', profile.target.providerId))
        return session.send(turn)
      })
    else {
      try {
        await session.send(turn)
      } catch (error) {
        // A retry has no draft to restore. Record its changes before the checkout can switch back.
        if (
          request.retryOf &&
          before !== null &&
          session.projection().turns.at(-1)?.retryOf === request.retryOf
        ) {
          diffs.track(session, cwd, before)
          await diffs.diffSettled(session.id)
        }
        throw error
      }
    }
    const turnId = session.projection().turns.at(-1)!.id
    diffs.track(session, cwd, before, async () => {
      await discard()
      const changed = await research?.changed()
      if (changed !== undefined && sessions.get(session.id) === session)
        await session.setChangedDuringResearch(turnId, changed)
    })
  }

  private async discussionContext(
    subject: TurnSubject,
    conversation: Conversation,
    cwd: string,
    requestedBranch: string | undefined,
    contextTokens?: number | null
  ): Promise<
    Pick<TurnRequest, 'developerInstructions' | 'evidence' | 'stageRecord' | 'validateContext'>
  > {
    const { store } = this.context
    if (subject.kind === 'planning')
      return {
        ...planningContinuity(store, subject.item, conversation),
        developerInstructions: planningConversationInstructions
      }
    if (subject.kind === 'run')
      return {
        ...(await implementationContinuity(
          store,
          subject.item,
          subject.run.id,
          cwd,
          requestedBranch
        )),
        developerInstructions: implementationConversationInstructions
      }
    if (subject.kind !== 'idea') return {}
    const { idea } = subject
    const related = idea.conversationIds.flatMap((id) =>
      id === conversation.id ? [] : (this.context.sessions.get(id)?.projection() ?? [])
    )
    return {
      ...ideaConversationContext(idea, conversation, related, contextTokens),
      validateContext: () => this.assertUnchanged(idea, conversation.id, related)
    }
  }

  /** What an agent learns of an Idea must still be agreed and available when its Turn starts. */
  private async assertUnchanged(
    idea: Idea,
    conversationId: string,
    related: readonly Conversation[]
  ): Promise<void> {
    const current = await this.context.directories.ideaFor(conversationId)
    if (
      !current ||
      agreedContext(current) !== agreedContext(idea) ||
      related.some(({ id, turns }) => {
        const source = this.context.sessions.get(id)?.projection()
        return (
          !current.conversationIds.includes(id) ||
          !source ||
          retainedDiscussionVersion(source.turns) !== retainedDiscussionVersion(turns)
        )
      })
    )
      throw new UserFacingError('The Idea changed before the Turn could start. Send it again.')
  }
}

function retainedDiscussionVersion(turns: Conversation['turns']): string {
  return JSON.stringify(
    continuationTurns(turns).flatMap(({ id, status, updatedAt }) =>
      status === 'completed' ? [[id, updatedAt]] : []
    )
  )
}

function agreedContext({
  title,
  objective,
  projectId,
  archived,
  findings,
  questions
}: Idea): string {
  const adopted = findings.filter(({ status }) => status === 'adopted')
  return JSON.stringify([title, objective, projectId, archived, adopted, questions])
}

/** Discovery and Planning never write; a Run writes unless the user asks to confirm changes. */
function turnPermission(
  subject: TurnSubject,
  conversation: Conversation,
  request: SendRequest
): ConversationPermission {
  if (subject.kind === 'idea' || subject.kind === 'planning') return 'restricted'
  return (
    request.permission ??
    conversation.permission ??
    (subject.kind === 'run' ? 'allowAll' : 'restricted')
  )
}

/** The method accepted when the attempt began, which later messages keep using. */
function pinnedMethod(subject: TurnSubject, conversation: Conversation): SkillMethod | undefined {
  if (subject.kind === 'chat') return undefined
  if (subject.kind === 'run')
    return (
      subject.run.executionInput?.methods.implementation ??
      subject.run.method ??
      emptySkillMethod('implementation')
    )
  return (
    (subject.kind === 'planning' ? subject.item.executionInput?.methods.planning : undefined) ??
    conversation.turns.findLast((turn) => turn.method)?.method
  )
}

async function tryCurrentBranch(cwd: string): Promise<string | null> {
  try {
    return (await currentBranch(cwd)) || null
  } catch {
    return null
  }
}

async function branchExists(cwd: string, branch: string): Promise<boolean> {
  try {
    await git(cwd, ['show-ref', '--verify', `refs/heads/${branch}`])
    return true
  } catch {
    return false
  }
}
