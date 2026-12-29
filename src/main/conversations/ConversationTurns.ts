import { latestTimelineEntry } from '../../shared/workItems/workItemTimeline.ts'
import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import type {
  Conversation,
  ConversationAttachment,
  ConversationPermission,
  OpenConversationReply,
  ConversationRequest,
  QueuedMessage
} from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import { canContinuePlanning } from '../../shared/workItems/planning.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import { emptySkillMethod, type SkillMethod } from '../../shared/skillMethods.ts'
import { ideaConversationInstructions } from './prompts/ideaConversationPrompt.ts'
import { implementationConversationInstructions } from './prompts/implementationConversationPrompt.ts'
import { planningConversationInstructions } from './prompts/planningConversationPrompt.ts'
import { currentBranch, git } from '../repository/git.ts'
import { snapshotTree } from '../repository/workspaceChanges.ts'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import {
  queueHoldMessages,
  type PreparedQueuedMessage,
  type QueuedStartValidation
} from './MessageQueue.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import { SkillMethodError } from './skills/SkillMethodError.ts'
import { enterBranch } from './turnBranch.ts'
import type { PlanningWorkflow } from './workflows/PlanningWorkflow.ts'
import type { ReviewWorkflow } from './workflows/ReviewWorkflow.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>

/** What a message continues: an Idea, a Run, the plan of a Work Item, or a plain chat. */
type TurnSubject =
  | { kind: 'idea'; run?: undefined; item?: undefined; idea: Idea }
  | { kind: 'run'; run: Run; item: WorkItemData }
  | { kind: 'planning'; run?: undefined; item: WorkItemData }
  | { kind: 'chat'; run?: undefined; item?: undefined }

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
    enqueue?: (session: RuntimeConversation, request: SendRequest) => Promise<OpenConversationReply>
  ): Promise<OpenConversationReply> {
    const { sessions, diffs, savedVersions } = this.context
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
      return enqueue(session, request)
    }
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
        if (conversation.purpose === 'review') return this.review.followUp(session, request)
        await this.sendTurn(session, request, await this.subject(conversation, request))
        return sessions.reply(session)
      }
    )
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
      if (!workItemId || !run || conversation.turns.at(-1)?.runId !== run.id)
        throw new UserFacingError('Retry Review before continuing.')
      const item = await store.item(workItemId)
      if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
        throw new UserFacingError('Accept implementation before continuing Review.')
      if (request.permission === 'restricted')
        throw new UserFacingError('Review requires workspace-write access.')
      if (request.branch && request.branch !== item.workspace?.branch)
        throw new UserFacingError('Review must stay on the Work Item branch.')
      permission = request.permission ?? 'allowAll'
      checkout = await dependencies.workItemDirectory(workItemId)
      target = run.profile.target
    } else if (conversation.purpose === 'implementation') {
      const { implementationRun: run, workItemId } = conversation
      if (!run || !workItemId) throw new UserFacingError('Implementation is unavailable.')
      if (request.permission === 'restricted')
        throw new UserFacingError('Implementation requires write permission.')
      if (conversation.turns.at(-1)?.runId !== run.id)
        throw new UserFacingError('Implementation Run cannot be continued from this Conversation.')
      permission = request.permission ?? 'allowAll'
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
      permission = request.permission ?? 'restricted'
      checkout = await directories.forConversation(conversation)
    }

    const available = target
      ? models.require(
          target,
          'The selected Model Target is unavailable. Retry or choose another target.'
        )
      : undefined
    const attachmentProblem = attachmentsIssue(
      (request.attachments ?? []).map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      getAttachmentPolicy(available?.capabilities)
    )
    if (attachmentProblem) throw new UserFacingError(attachmentProblem)

    const checkoutBranch = idea ? null : await tryCurrentBranch(checkout)
    const branch = idea ? null : (request.branch ?? checkoutBranch)
    return {
      permission,
      checkout,
      branch,
      checkoutBranch,
      confirmUnownedBranch: request.confirmUnownedBranch ?? false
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
      if (message.checkoutBranch && liveBranch && liveBranch !== message.checkoutBranch)
        return {
          ok: false,
          reason: 'branchChanged',
          detail: `Branch changed from ${message.checkoutBranch} to ${liveBranch}.`
        }
      if (message.branch && liveBranch && message.branch !== liveBranch) {
        if (message.permission !== 'restricted')
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch changed from ${message.branch} to ${liveBranch}.`
          }
        if (!(await branchExists(expectedCheckout, message.branch)))
          return {
            ok: false,
            reason: 'branchChanged',
            detail: `Branch ${message.branch} is no longer available.`
          }
      } else if (message.branch && !liveBranch && message.checkoutBranch) {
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
    const { sessions, diffs, savedVersions } = this.context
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
    await sessions.change(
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
        if (conversation.purpose === 'review') {
          await this.review.followUp(session, request)
          return
        }
        await this.sendTurn(session, request, await this.subject(conversation, request))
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
      if (request.permission === 'restricted')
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
    subject: TurnSubject
  ): Promise<void> {
    const { sessions, store, directories, models, methods, runs, diffs, dependencies } =
      this.context
    const conversation = session.projection()
    const { run, item } = subject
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
    const isKnown = sessions.get(session.id) === session
    const permission = turnPermission(subject, request)
    const readOnly = permission === 'restricted'
    const checkout =
      subject.kind === 'run'
        ? await dependencies.workItemDirectory(subject.item.id)
        : await directories.forConversation(conversation)
    const { cwd, discard } = request.branch
      ? await enterBranch(store, {
          branch: request.branch,
          cwd: checkout,
          readOnly,
          confirmed: request.confirmUnownedBranch ?? false,
          item
        })
      : { cwd: checkout, discard: async () => {} }
    try {
      if (isKnown && sessions.get(session.id) !== session)
        throw new UserFacingError('Conversation was deleted before the Turn could start.')
      sessions.add(session)
      const readSkills = methods.skillsReader(session, cwd)
      const direct = await methods.mentioned(request.prompt, readSkills)
      const method = await methods.prepare(session, {
        cwd,
        direct,
        readSkills,
        slot:
          subject.kind === 'planning' ? 'planning' : subject.kind === 'idea' ? 'discovery' : null,
        pinned: pinnedMethod(subject, conversation)
      })
      const before = readOnly ? null : await snapshotTree(cwd)
      const turn: Parameters<typeof session.send>[0] = {
        prompt: request.prompt,
        cwd,
        connect: dependencies.connect,
        permission,
        skills: direct,
        ...(run ? { run: { id: run.id, target: run.profile.target } } : {}),
        ...methods.turnOptions(session, method, readSkills),
        executionInput: run ? run.executionInput : item?.executionInput,
        developerInstructions: this.instructions(subject, conversation),
        contextTokens:
          available?.capabilities?.configuredContextTokens ??
          available?.capabilities?.maxContextTokens,
        planningIsAbsurd:
          !!item &&
          latestTimelineEntry(item.timeline, 'planning_started')?.payload.difficulty === 'absurd',
        context: request.context,
        attachments: request.attachments,
        attachmentPolicy,
        saveAttachments: (turnId, attachments) =>
          dependencies.persistence.saveAttachments(session.id, turnId, attachments)
      }
      if (subject.kind === 'run')
        await runs.continue(session, subject.item.id, subject.run, () => {
          const { id, profile } = subject.run
          runs.describe(id, () => session.work('implementing', profile.target.providerId))
          return session.send(turn)
        })
      else await session.send(turn)
      diffs.track(session, cwd, before, discard)
    } catch (error) {
      await discard().catch(reportUnexpectedError)
      throw error
    }
  }

  private instructions(subject: TurnSubject, conversation: Conversation): string | undefined {
    if (subject.kind === 'planning') return planningConversationInstructions
    if (subject.kind === 'run') return implementationConversationInstructions
    if (subject.kind !== 'idea') return undefined
    const related = subject.idea.conversationIds.flatMap(
      (id) => this.context.sessions.get(id)?.projection() ?? []
    )
    return ideaConversationInstructions(subject.idea, conversation, related)
  }
}

/** Discovery and Planning never write; a Run writes unless the user asks to confirm changes. */
function turnPermission(subject: TurnSubject, request: SendRequest): ConversationPermission {
  if (subject.kind === 'idea' || subject.kind === 'planning') return 'restricted'
  return request.permission ?? (subject.kind === 'run' ? 'allowAll' : 'restricted')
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
