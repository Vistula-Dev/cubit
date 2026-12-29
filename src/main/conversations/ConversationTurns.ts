import { latestTimelineEntry } from '../../shared/workItems/workItemTimeline.ts'
import { getAttachmentPolicy, attachmentsIssue } from '../../shared/attachmentPolicy.ts'
import type {
  Conversation,
  ConversationPermission,
  OpenConversationReply,
  ConversationRequest
} from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import { canContinuePlanning } from '../../shared/workItems/planning.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import { emptySkillMethod, type SkillMethod } from '../../shared/skillMethods.ts'
import { ideaConversationContext } from './prompts/ideaConversationPrompt.ts'
import { continuationTurns } from './continuationRecords.ts'
import { implementationConversationInstructions } from './prompts/implementationConversationPrompt.ts'
import { planningConversationInstructions } from './prompts/planningConversationPrompt.ts'
import { snapshotTree } from '../repository/workspaceChanges.ts'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import { SkillMethodError } from './skills/SkillMethodError.ts'
import { enterBranch } from './turnBranch.ts'
import type { TurnRequest } from './TurnRequest.ts'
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

  async send(request: SendRequest): Promise<OpenConversationReply> {
    const { sessions, diffs, savedVersions } = this.context
    const session =
      'conversationId' in request
        ? sessions.require(request.conversationId)
        : sessions.create(request.projectId, undefined, request.target, request.newConversationId)
    if ('projectId' in request && sessions.get(session.id))
      throw new UserFacingError('This Conversation already exists.')
    if (session.active) throw new UserFacingError('A Conversation Turn is already active.')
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
      const contextTokens =
        available?.capabilities?.configuredContextTokens ??
        available?.capabilities?.maxContextTokens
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
        ...this.discussionContext(subject, conversation, contextTokens),
        contextTokens,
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

  private discussionContext(
    subject: TurnSubject,
    conversation: Conversation,
    contextTokens?: number | null
  ): Pick<TurnRequest, 'developerInstructions' | 'evidence' | 'validateContext'> {
    if (subject.kind === 'planning')
      return { developerInstructions: planningConversationInstructions }
    if (subject.kind === 'run')
      return { developerInstructions: implementationConversationInstructions }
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
