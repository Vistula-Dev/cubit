import { randomUUID } from 'node:crypto'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationModelTarget,
  type ConversationReply
} from '../../../shared/conversations.ts'
import type { ImplementationRun } from '../../../shared/implementationRuns.ts'
import {
  approvedImplementationPlan,
  getPlanningProposal,
  getSavedPlans,
  type PlanProposal
} from '../../../shared/planning.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import { emptySkillMethod } from '../../../shared/skillMethods.ts'
import { currentBranch, headCommit } from '../../repository/git.ts'
import {
  hasUncommittedChanges,
  repositoryChanges,
  snapshotTree,
  type WorkspaceChanges
} from '../../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../../repository/WorkspaceGitError.ts'
import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import { appendToTimeline, changeRun, newRun } from '../../workItems/WorkItemRuns.ts'
import { rejectChange } from '../../persistence/SavedState.ts'
import { canRestartMethod } from '../ConversationMethods.ts'
import type { RuntimeConversation } from '../RuntimeConversation.ts'
import { SkillMethodError } from '../SkillMethodError.ts'
import { implementationConversationInstructions } from '../prompts/implementationConversationPrompt.ts'
import { commitWorkspace } from './commitWorkspace.ts'
import type { PlanningWorkflow } from './PlanningWorkflow.ts'
import type { ReviewWorkflow } from './ReviewWorkflow.ts'
import type { WorkflowContext } from './WorkflowContext.ts'
import { promptTasks } from '../prompts/promptTasks.ts'

const failureFallback = 'The implementation agent could not start. Check its provider.'
const retryPrompt =
  'Retry the interrupted turn from the current worktree and conversation state. Preserve completed work and continue the latest user request.'

/** Answers an accepted plan whose implementation has started. */
function accepted(reply: ConversationReply): ConversationReply<'acceptPlanning'> {
  return reply.ok ? { ...reply, implementationTargetRequired: false } : reply
}

/** Turns an accepted plan into committed changes that are ready for Review. */
export class ImplementationWorkflow {
  private readonly context: WorkflowContext
  private readonly planning: PlanningWorkflow
  private readonly review: ReviewWorkflow

  constructor(context: WorkflowContext, planning: PlanningWorkflow, review: ReviewWorkflow) {
    this.context = context
    this.planning = planning
    this.review = review
  }

  /** Accepts a plan and implements it, or asks for a target if none was chosen yet. */
  async acceptPlan(
    conversationId: string,
    proposalId: string,
    requestedTarget?: ConversationModelTarget
  ): Promise<ConversationReply<'acceptPlanning'>> {
    const { sessions } = this.context
    const session = sessions.get(conversationId)
    const workItemId = session?.projection().workItemId
    if (!session || !workItemId)
      throw new UserFacingError('Conversation is not bound to a Work Item.')
    if (session.active || this.planning.isStarting(conversationId))
      throw new UserFacingError('Wait for planning to finish before accepting.')
    return sessions.change(conversationId, 'Plan acceptance is already in progress.', async () => {
      const conversation = session.projection()
      const item = await this.context.store.item(workItemId)
      const problem = proposalProblem(conversation, item, proposalId)
      if (problem) throw new UserFacingError(problem)
      const implementation = sessions.forWorkItem(workItemId, 'implementation')
      if (!implementation)
        return requestedTarget
          ? accepted(
              await this.implementFirstPlan(session, workItemId, proposalId, requestedTarget)
            )
          : { ok: true, conversation, implementationTargetRequired: true }
      if (implementation.active)
        throw new UserFacingError(
          'Wait for the implementation turn to finish before accepting a new plan.'
        )
      return sessions.change(
        implementation.id,
        'Implementation is changing. Retry this action.',
        async () => {
          const { implementationRun: run, target } = await sessions.describe(
            implementation.projection()
          )
          if (run)
            return accepted(
              await this.implementRevisedPlan(session, workItemId, implementation, run, proposalId)
            )
          if (!target) throw new UserFacingError('The implementation Model Target is unavailable.')
          return accepted(
            await this.implementFirstPlan(session, workItemId, proposalId, target, implementation)
          )
        }
      )
    })
  }

  /** Continues the latest Run after its Turn failed or was interrupted. */
  async retry(conversationId: string): Promise<ConversationReply> {
    const { sessions, diffs } = this.context
    return sessions.change(
      conversationId,
      'Implementation is changing. Retry this action.',
      async () => {
        const session = sessions.get(conversationId)
        if (session?.active) throw new UserFacingError('A Conversation Turn is already active.')
        await diffs.settled(conversationId)
        const status = session?.projection().turns.at(-1)?.status
        if (!session || (status !== 'failed' && status !== 'interrupted'))
          throw new UserFacingError('Implementation cannot be retried now.')
        return this.continueLatestRun(session, retryPrompt)
      }
    )
  }

  async changes(conversationId: string): Promise<ConversationReply<'implementationChanges'>> {
    const { sessions, store, dependencies } = this.context
    const session = sessions.get(conversationId)
    const conversation = session?.projection()
    if (!session || !conversation?.workItemId || conversation.purpose !== 'implementation')
      throw new UserFacingError('Implementation was not found.')
    const cwd = await dependencies.workItemDirectory(conversation.workItemId)
    const item = await store.item(conversation.workItemId)
    const changes = await repositoryChanges(cwd, item.workspace!.baseCommit)
    return {
      ok: true,
      conversation: await sessions.describe(conversation),
      diff: [changes.committedDiff, changes.workingTreeDiff].filter(Boolean).join('\n'),
      hasChanges: await hasUncommittedChanges(cwd)
    }
  }

  /** Commits the implementation and hands it over to Review. */
  async finish(
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<ConversationReply> {
    const { sessions } = this.context
    const session = sessions.get(conversationId)
    if (!session || session.active)
      throw new UserFacingError('Implementation Run cannot be finished now.')
    return sessions.change(
      conversationId,
      'Implementation Run is changing. Retry this action.',
      () => this.acceptChanges(session, target)
    )
  }

  /** Sends the changes requested by a Review to the accepted implementation. */
  async applyReviewChanges(reviewId: string, prompt: string): Promise<ConversationReply> {
    const { sessions } = this.context
    const { implementation } = await this.review.unresolved(reviewId)
    return sessions.change(reviewId, 'Wait for the active workflow to finish.', () =>
      sessions.change(implementation.id, 'Wait for the active workflow to finish.', () =>
        this.continueLatestRun(implementation, prompt)
      )
    )
  }

  /** Continues the accepted plan as a new Run with the method that is selected now. */
  async restart(session: RuntimeConversation, workItemId: string): Promise<ConversationReply> {
    const { sessions, store, methods, runs, dependencies } = this.context
    const conversation = await sessions.describe(session.projection())
    const item = await store.item(workItemId)
    const prior = conversation.implementationRun
    if (!canRestartMethod(conversation, item) || !prior)
      throw new SkillMethodError('Implementation method cannot restart at the current Stage.')
    const cwd = await dependencies.workItemDirectory(item.id)
    const method = await methods.prepare(session, { cwd, slot: 'implementation' })
    const run = {
      ...newRun(randomUUID(), prior.profile.target),
      profile: prior.profile,
      method,
      ...(prior.executionInput
        ? {
            executionInput: {
              ...prior.executionInput,
              id: randomUUID(),
              createdAt: new Date().toISOString(),
              methods: {
                ...prior.executionInput.methods,
                implementation: method ?? emptySkillMethod('implementation')
              }
            }
          }
        : {})
    }
    runs.claim(run.id)
    try {
      await store.change(item.id, (current) =>
        changeRun(current, prior.id, (saved) =>
          saved.finishedAt
            ? saved
            : { ...saved, status: 'cancelled', finishedAt: new Date().toISOString() }
        )
      )
    } catch (error) {
      runs.release(run.id)
      throw error
    }
    methods.unblock(session.id)
    return this.startRun(
      session,
      item.id,
      run,
      `Continue the accepted Implementation Plan using this newly reviewed method. Preserve all existing workspace work. Never create commits or interact with remotes.\n\n${approvedImplementationPlan(item)}`
    )
  }

  private async implementFirstPlan(
    planning: RuntimeConversation,
    workItemId: string,
    proposalId: string,
    target: ConversationModelTarget,
    /** A Conversation left by an earlier attempt that failed before its Run was saved. */
    existing?: RuntimeConversation
  ): Promise<ConversationReply> {
    const { sessions, store, models, methods, runs, dependencies } = this.context
    models.require(target)
    const { projectId, title } = planning.projection()
    const runId = randomUUID()
    runs.claim(runId)
    let run: ImplementationRun
    let session: RuntimeConversation
    let plan: string | null
    try {
      const cwd = await dependencies.prepareWorkItemDirectory(workItemId)
      const { executionInput } = await store.item(workItemId)
      const method = await methods.prepare(planning, {
        cwd,
        slot: 'implementation',
        pinned: executionInput?.methods.implementation,
        target
      })
      await this.savePlan(planning, proposalId)
      run = newRun(runId, target, { method, executionInput: structuredClone(executionInput) })
      session =
        existing ??
        (await sessions.addForWorkItem(projectId, target, {
          workItemId,
          purpose: 'implementation',
          title: `${title} - Implementation`
        }))
      plan = approvedImplementationPlan(await store.item(workItemId))
    } catch (error) {
      runs.release(runId)
      throw error
    }
    return this.startRun(
      session,
      workItemId,
      run,
      `${promptTasks.implementation} in the current Work Item Workspace. Never create commits or interact with remotes.\n\n${plan}`
    )
  }

  private async implementRevisedPlan(
    planning: RuntimeConversation,
    workItemId: string,
    implementation: RuntimeConversation,
    run: ImplementationRun,
    proposalId: string
  ): Promise<ConversationReply> {
    const { store, models, methods, runs, diffs, dependencies } = this.context
    const { target } = run.profile
    models.require(target)
    await diffs.settled(implementation.id)
    runs.claim(run.id)
    let plans: PlanProposal[]
    try {
      await methods.prepare(planning, {
        cwd: await dependencies.prepareWorkItemDirectory(workItemId),
        slot: 'implementation',
        pinned: run.executionInput?.methods.implementation ?? run.method,
        target
      })
      await this.savePlan(planning, proposalId)
      plans = getSavedPlans(await store.item(workItemId)).slice(-2)
    } catch (error) {
      runs.release(run.id)
      throw error
    }
    const [previous, revised] = plans
    return this.continueRun(
      implementation,
      workItemId,
      run,
      `The user accepted a revised Implementation Plan. Treat it as a request for follow-up changes. Compare it with the previously accepted plan and focus on the differences, preserving existing work.\n\nPrevious plan:\n${revised ? previous.content : '(none)'}\n\nRevised plan:\n${(revised ?? previous).content}`
    )
  }

  /** Saves the acceptance of a proposal after checking that it is still the current one. */
  private async savePlan(planning: RuntimeConversation, proposalId: string): Promise<void> {
    const { store, dependencies } = this.context
    const { workItemId } = planning.projection()
    await store.save((state) => {
      const item = state.workItems.find(({ id }) => id === workItemId)
      if (!item?.assistanceMode) return rejectChange('Assisted Work Item was not found.')
      const conversation = planning.projection()
      const problem = proposalProblem(conversation, item, proposalId)
      if (problem) return rejectChange(problem)
      const proposal = getPlanningProposal(conversation, item)!
      const accepted = appendToTimeline(item, {
        type: 'implementation_plan_accepted',
        description: 'Implementation Plan accepted.',
        payload: {
          content: proposal.content,
          proposalId: proposal.id,
          version: getSavedPlans(item).length + 1
        }
      })
      return {
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((other) => (other.id === item.id ? accepted : other))
        }
      }
    })
    dependencies.emit({ conversation: planning.projection() })
  }

  /** Saves a new Run, whose slot the caller holds, and starts its first Turn. */
  private async startRun(
    session: RuntimeConversation,
    workItemId: string,
    run: ImplementationRun,
    prompt: string
  ): Promise<ConversationReply> {
    const { store, sessions, runs, dependencies } = this.context
    try {
      const cwd = await dependencies.prepareWorkItemDirectory(workItemId)
      await store.save((state) => {
        const item = state.workItems.find(({ id }) => id === workItemId)
        if (!item?.workspace || !approvedImplementationPlan(item))
          return rejectChange('Work Item is no longer ready for Implementation.')
        const started = appendToTimeline(
          { ...item, implementationRuns: [...item.implementationRuns, run] },
          {
            agentRunId: run.id,
            type: 'implementation_started',
            description: 'Implementation Run started.',
            payload: { target: run.profile.target, executionLimits: run.profile.executionLimits }
          }
        )
        return {
          ok: true,
          value: {
            ...state,
            workItems: state.workItems.map((other) => (other.id === workItemId ? started : other))
          }
        }
      })
      runs.startDeadline(session, workItemId, run)
      await this.send(session, workItemId, cwd, run, prompt)
      return {
        ok: true,
        conversation: await sessions.describe(session.projection())
      }
    } catch (error) {
      await runs.abandon(workItemId, run.id, userMessage(error, failureFallback))
      throw error
    }
  }

  private async continueLatestRun(
    session: RuntimeConversation,
    prompt: string
  ): Promise<ConversationReply> {
    const { sessions, models, runs } = this.context
    const { workItemId, implementationRun: run } = await sessions.describe(session.projection())
    if (!workItemId || !run) throw new UserFacingError('Implementation cannot be retried now.')
    models.require(run.profile.target)
    runs.claim(run.id)
    return this.continueRun(session, workItemId, run, prompt)
  }

  /** Starts another Turn of a Run, whose slot the caller holds. */
  private async continueRun(
    session: RuntimeConversation,
    workItemId: string,
    run: ImplementationRun,
    prompt: string
  ): Promise<ConversationReply> {
    const { sessions, runs, diffs, dependencies } = this.context
    try {
      await diffs.settled(session.id)
      await runs.reopen(session, workItemId, run)
      const cwd = await dependencies.workItemDirectory(workItemId)
      await this.send(session, workItemId, cwd, run, prompt)
      return await sessions.reply(session)
    } catch (error) {
      await runs.abandon(workItemId, run.id, userMessage(error, failureFallback))
      throw error
    }
  }

  private async send(
    session: RuntimeConversation,
    workItemId: string,
    cwd: string,
    run: ImplementationRun,
    prompt: string
  ): Promise<void> {
    const { methods, diffs, dependencies } = this.context
    await this.readyDirectory(workItemId)
    const method = await methods.prepare(session, {
      cwd,
      slot: 'implementation',
      pinned:
        run.executionInput?.methods.implementation ??
        run.method ??
        emptySkillMethod('implementation')
    })
    const before = await snapshotTree(cwd)
    await session.send({
      prompt,
      cwd,
      connect: dependencies.connect,
      permission: 'allowAll',
      promptOrigin: 'injected',
      run: { id: run.id, target: run.profile.target },
      ...methods.turnOptions(session, method, cwd, run.profile.target),
      executionInput: run.executionInput,
      developerInstructions: implementationConversationInstructions
    })
    diffs.track(session, cwd, before)
  }

  /** The Workspace of a Work Item whose prerequisites are delivered. */
  async readyDirectory(workItemId: string): Promise<string> {
    const { dependencies } = this.context
    try {
      await dependencies.prepareWorkItemForExecution(workItemId)
      return await dependencies.workItemDirectory(workItemId)
    } catch (error) {
      throw new SkillMethodError(userMessage(error, 'The Work Item Workspace is not ready.'))
    }
  }

  private async acceptChanges(
    session: RuntimeConversation,
    requestedTarget?: ConversationModelTarget
  ): Promise<ConversationReply> {
    const { sessions, store, models, runs, diffs, dependencies } = this.context
    await diffs.settled(session.id)
    const conversation = await sessions.describe(session.projection())
    const { workItemId } = conversation
    if (!workItemId) throw new UserFacingError('Conversation is not bound to a Work Item.')
    const review = sessions.forWorkItem(workItemId, 'review')
    const reviewTarget = review?.projection().target ?? requestedTarget
    if (!reviewTarget) throw new UserFacingError('Choose a Model Target for Review.')
    models.require(reviewTarget)
    if (review && (review.active || sessions.isChanging(review.id)))
      throw new UserFacingError('Review is already active.')
    const run = conversation.implementationRun
    if (!run || conversation.turns.at(-1)?.runId !== run.id)
      throw new UserFacingError('Implementation Run cannot be finished now.')
    const item = await store.item(workItemId)
    const project = await store.project(item.projectId)
    if (!item.workspace) throw new UserFacingError('Work Item Workspace is unavailable.')
    const cwd = await dependencies.workItemDirectory(workItemId)
    if ((await currentBranch(cwd)) !== item.workspace.branch)
      throw new UserFacingError('Return to the implementation primary branch before accepting.')
    if (!(await hasUncommittedChanges(cwd)))
      throw new UserFacingError('There are no changes to accept.')
    runs.claim(run.id)
    let message: string
    try {
      message = await commitWorkspace({
        cwd,
        project,
        target: models.commitMessages ?? run.profile.target,
        connect: dependencies.connect,
        subject: 'implementation changes',
        retry: 'Review the changes and accept again.'
      })
    } finally {
      runs.release(run.id)
    }
    const commit = await headCommit(cwd)
    const changes = await acceptedChanges(cwd, item.workspace.baseCommit, commit)
    await this.recordAcceptance(workItemId, conversation, run, { commit, message }, changes)
    await sessions.announce(session)
    return sessions.reply(await this.review.start(conversation, reviewTarget))
  }

  private async recordAcceptance(
    workItemId: string,
    conversation: Conversation,
    run: ImplementationRun,
    committed: { commit: string; message: string },
    changes: WorkspaceChanges
  ): Promise<void> {
    const turns = conversation.turns.filter(({ runId }) => runId === run.id)
    const output = turns.at(-1)?.assistantText ?? ''
    const acceptedAt = new Date().toISOString()
    await this.context.store.change(workItemId, (item) =>
      changeRun(
        appendToTimeline(item, {
          agentRunId: run.id,
          type: 'implementation_accepted',
          description: 'Implementation accepted.',
          payload: { output, ...committed }
        }),
        run.id,
        (saved) => ({
          ...saved,
          status: 'completed',
          finishedAt: acceptedAt,
          actionLedger: actionLedger(turns),
          stageResult: { content: output, ...changes, acceptedAt }
        })
      )
    )
  }
}

function proposalProblem(
  conversation: Conversation,
  item: WorkItemData,
  proposalId: string
): string | null {
  if (isConversationTurnActive(conversation.turns.at(-1)))
    return 'Wait for planning to finish before accepting.'
  const plannedInput = conversation.turns.find(({ id }) => id === proposalId)?.executionInput
  if (item.executionInput && plannedInput?.id !== item.executionInput.id)
    return 'The accepted Idea input changed. Generate a new plan before accepting.'
  const proposal: PlanProposal | null = getPlanningProposal(conversation, item)
  return proposal?.id === proposalId
    ? null
    : 'The plan proposal changed. Review the current proposal.'
}

function actionLedger(turns: Conversation['turns']): ImplementationRun['actionLedger'] {
  return turns.flatMap(({ activities }) =>
    activities.flatMap(({ type, title, status, exitCode, updatedAt }) =>
      type === 'reasoning'
        ? []
        : [
            {
              type,
              title,
              status,
              ...(exitCode === undefined ? {} : { exitCode }),
              timestamp: updatedAt
            }
          ]
    )
  )
}

async function acceptedChanges(
  cwd: string,
  baseCommit: string,
  commit: string
): Promise<WorkspaceChanges> {
  try {
    return await repositoryChanges(cwd, baseCommit)
  } catch (error) {
    throw new UserFacingError(
      `Implementation commit ${commit} was created, but Cubit could not finish acceptance. Do not retry acceptance until the commit and workspace have been inspected. ${error instanceof WorkspaceGitError ? error.message : 'Check the repository.'}`
    )
  }
}
