import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import type {
  Conversation,
  ConversationPermission,
  ConversationReply,
  ConversationRequest
} from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas.ts'
import type { ImplementationRun } from '../../shared/implementationRuns.ts'
import { canContinuePlanning } from '../../shared/planning.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import { emptySkillMethod, type SkillMethod } from '../../shared/skillMethods.ts'
import { ideaConversationInstructions } from './prompts/ideaConversationPrompt.ts'
import { implementationConversationInstructions } from './prompts/implementationConversationPrompt.ts'
import { planningConversationInstructions } from './prompts/planningConversationPrompt.ts'
import { snapshotTree } from '../repository/workspaceChanges.ts'
import { UserFacingError } from '../UserFacingError.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import { SkillMethodError } from './SkillMethodError.ts'
import { enterBranch } from './turnBranch.ts'
import type { ImplementationWorkflow } from './workflows/ImplementationWorkflow.ts'
import type { PlanningWorkflow } from './workflows/PlanningWorkflow.ts'
import type { ReviewWorkflow } from './workflows/ReviewWorkflow.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>

/** What a message continues: an Idea, a Run, the plan of a Work Item, or a plain chat. */
type TurnSubject =
  | { kind: 'idea'; idea: Idea }
  | { kind: 'run'; run: ImplementationRun; item: WorkItemData }
  | { kind: 'planning'; item: WorkItemData }
  | { kind: 'chat'; item?: undefined }

/** Sends the messages that a user writes in a Conversation. */
export class ConversationTurns {
  private readonly context: WorkflowContext
  private readonly planning: PlanningWorkflow
  private readonly implementation: ImplementationWorkflow
  private readonly review: ReviewWorkflow

  constructor(
    context: WorkflowContext,
    workflows: {
      planning: PlanningWorkflow
      implementation: ImplementationWorkflow
      review: ReviewWorkflow
    }
  ) {
    this.context = context
    this.planning = workflows.planning
    this.implementation = workflows.implementation
    this.review = workflows.review
  }

  async send(request: SendRequest): Promise<ConversationReply> {
    const { sessions, diffs } = this.context
    const session =
      'conversationId' in request
        ? sessions.require(request.conversationId)
        : sessions.create(request.projectId, undefined, request.target)
    if (session.active) throw new UserFacingError('A Conversation Turn is already active.')
    return sessions.change(
      session.id,
      'Implementation Run is changing. Retry this action.',
      async () => {
        await diffs.settled(session.id)
        const conversation = session.projection()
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
    const run = subject.kind === 'run' ? subject.run : undefined
    const item = 'item' in subject ? subject.item : undefined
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
    const checkout = run
      ? await this.implementation.readyDirectory(item!.id)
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
      const direct = await methods.mentioned(session, request.prompt, cwd)
      const method = await methods.prepare(session, {
        cwd,
        direct,
        slot:
          subject.kind === 'planning' ? 'planning' : subject.kind === 'idea' ? 'discovery' : null,
        pinned: pinnedMethod(subject, conversation)
      })
      const before = readOnly ? null : await snapshotTree(cwd)
      if (run) {
        runs.claim(run.id)
        await runs.reopen(session, item!.id, run)
      }
      const estimate = item?.timeline.findLast(({ type }) => type === 'planning_started')
      await session.send({
        prompt: request.prompt,
        cwd,
        connect: dependencies.connect,
        permission,
        skills: direct,
        ...(run ? { run: { id: run.id, target: run.profile.target } } : {}),
        ...methods.turnOptions(session, method, cwd),
        executionInput: run ? run.executionInput : item?.executionInput,
        developerInstructions: this.instructions(subject, conversation),
        planningIsAbsurd:
          estimate?.type === 'planning_started' && estimate.payload.difficulty === 'absurd',
        attachments: request.attachments,
        attachmentPolicy,
        saveAttachments: (turnId, attachments) =>
          dependencies.persistence.saveAttachments(session.id, turnId, attachments)
      })
      diffs.track(session, cwd, before, discard)
    } catch (error) {
      if (run) runs.release(run.id)
      await discard()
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
