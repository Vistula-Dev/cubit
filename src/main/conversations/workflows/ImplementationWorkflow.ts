import type { ConversationModelTarget } from '../../../shared/modelTargets.ts'
import { randomUUID } from 'node:crypto'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationPermission,
  type ConversationReply,
  type OpenConversationReply
} from '../../../shared/conversations.ts'
import { newChanges, type ChangeStatus } from '../../../shared/workItems/changeSet.ts'
import type { Run } from '../../../shared/workItems/runs.ts'
import {
  getCurrentAcceptedPlan,
  getPlanningProposal,
  getAcceptedPlans,
  type PlanProposal
} from '../../../shared/workItems/planning.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import { emptySkillMethod } from '../../../shared/skillMethods.ts'
import {
  getCurrentWorkItemTimeline,
  type WorkItemTimelineEntry
} from '../../../shared/workItems/workItemTimeline.ts'
import {
  commitMessageOf,
  currentBranch,
  git,
  hasCommitsSince,
  headCommit
} from '../../repository/git.ts'
import {
  filesInTreeDiff,
  hasUncommittedChanges,
  repositoryChanges,
  snapshotTree,
  type WorkspaceChanges
} from '../../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../../repository/WorkspaceGitError.ts'
import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import { WorkItemChanges, type WorkspaceChangeState } from '../../workItems/WorkItemChanges.ts'
import { appendToTimeline, changeRun, newRun } from '../../workItems/WorkItemRuns.ts'
import { canRestartMethod } from '../ConversationMethods.ts'
import type { RuntimeConversation } from '../RuntimeConversation.ts'
import type { TurnRequest } from '../TurnRequest.ts'
import { SkillMethodError } from '../skills/SkillMethodError.ts'
import { implementationConversationInstructions } from '../prompts/implementationConversationPrompt.ts'
import { commitWorkspace } from './commitWorkspace.ts'
import type { PlanningWorkflow } from './PlanningWorkflow.ts'
import type { ReviewWorkflow } from './ReviewWorkflow.ts'
import { implementationContinuity } from './stageContinuity.ts'
import type { WorkflowContext } from './WorkflowContext.ts'
import { promptTasks } from '../prompts/promptTasks.ts'

const retryPrompt =
  'Retry the interrupted turn from the current worktree and conversation state. Preserve completed work and continue the latest user request.'

/** Answers an accepted plan whose implementation has started. */
function accepted(reply: OpenConversationReply): ConversationReply<'acceptPlan'> {
  return reply.ok ? { ...reply, implementationTargetRequired: false } : reply
}

/** What a message to the Implementation Agent carries besides its text. */
type MessageOptions = Partial<Pick<TurnRequest, 'permission' | 'rememberPermission' | 'context'>>

/** Turns an accepted plan into committed changes that are ready for Review. */
export class ImplementationWorkflow {
  private readonly context: WorkflowContext
  private readonly planning: PlanningWorkflow
  private readonly review: ReviewWorkflow
  private readonly workItemChanges = new WorkItemChanges()
  private readonly onAccepted?: (conversationId: string) => Promise<void>

  constructor(
    context: WorkflowContext,
    planning: PlanningWorkflow,
    review: ReviewWorkflow,
    onAccepted?: (conversationId: string) => Promise<void>
  ) {
    this.context = context
    this.planning = planning
    this.review = review
    this.onAccepted = onAccepted
  }

  /** Accepts a plan and implements it, or asks for a target if none was chosen yet. */
  async acceptPlan(
    conversationId: string,
    proposalId: string,
    requestedTarget?: ConversationModelTarget
  ): Promise<ConversationReply<'acceptPlan'>> {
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
  async retry(
    conversationId: string,
    expectedTurnId?: string | null,
    permission?: ConversationPermission
  ): Promise<OpenConversationReply> {
    const { sessions, diffs, savedVersions } = this.context
    return sessions.change(
      conversationId,
      'Implementation is changing. Retry this action.',
      async () => {
        const session = sessions.get(conversationId)
        if (session?.active) throw new UserFacingError('A Conversation Turn is already active.')
        await diffs.settled(conversationId)
        const workItemId = session?.projection().workItemId
        if (workItemId) await savedVersions.settled(workItemId)
        const conversation = session?.projection()
        const latest = conversation?.turns.at(-1)
        const status = latest?.status
        if (!session || !latest || (status !== 'failed' && status !== 'interrupted'))
          throw new UserFacingError('Implementation cannot be retried now.')
        if (expectedTurnId !== undefined && latest.id !== expectedTurnId)
          throw new UserFacingError('Implementation already continued in another window.')
        const nextPermission = permission ?? conversation?.permission ?? 'allowAll'
        if (nextPermission === 'restricted')
          throw new UserFacingError('Implementation requires write permission.')
        return this.continueLatestRun(session, retryPrompt, {
          permission: nextPermission,
          rememberPermission: Boolean(permission)
        })
      }
    )
  }

  private implementationItem(conversationId: string): string {
    const { sessions } = this.context
    const session = sessions.get(conversationId)
    const conversation = session?.projection()
    if (!session || !conversation?.workItemId || conversation.purpose !== 'implementation')
      throw new UserFacingError('Implementation was not found.')
    return conversation.workItemId
  }

  async status(conversationId: string): Promise<ConversationReply<'implementationStatus'>> {
    const id = this.implementationItem(conversationId)
    const { dependencies, sessions, store } = this.context
    // Planning only reads, so it does not stand in the way of accepting.
    const working = (['implementation', 'review'] as const).some(
      (purpose) => sessions.forWorkItem(id, purpose)?.active
    )
    try {
      const [cwd, item] = await Promise.all([
        dependencies.locateWorkItemDirectory(id),
        store.item(id)
      ])
      const workspace = item.workspace!
      const changes = await this.workItemChanges.read({
        cwd,
        baseCommit: workspace.baseCommit,
        acceptedCommit: lastAcceptedCommit(item)
      })
      return {
        ok: true,
        changeSet: changes.changeSet,
        status: working
          ? { state: 'working' }
          : changeStatus(changes, workspace.branch, this.agentWorks(id))
      }
    } catch (error) {
      const reason = userMessage(error, 'The changes could not be checked.')
      return {
        ok: true,
        changeSet: null,
        status: working ? { state: 'working' } : { state: 'unavailable', reason }
      }
    }
  }

  /** Whether any Conversation of the Work Item, which all use its worktree, has an active Turn. */
  private agentWorks(workItemId: string): boolean {
    return this.context.sessions
      .all()
      .some((session) => session.active && session.projection().workItemId === workItemId)
  }

  /** Checks out the recorded branch in a clean worktree. It never stashes, discards or commits. */
  async returnToBranch(
    conversationId: string
  ): Promise<ConversationReply<'returnToWorkItemBranch'>> {
    const id = this.implementationItem(conversationId)
    const { checkouts, dependencies, savedVersions, sessions, store } = this.context
    const session = sessions.require(conversationId)
    const checkOut = async (): Promise<ConversationReply<'returnToWorkItemBranch'>> => {
      if (this.agentWorks(id)) throw new UserFacingError(waitForAgent)
      const [cwd, item] = await Promise.all([
        dependencies.locateWorkItemDirectory(id),
        store.item(id)
      ])
      const { branch } = item.workspace!
      // Commits made without a branch could be lost by leaving them.
      if (!(await currentBranch(cwd))) throw new UserFacingError(noBranch(branch))
      if (await hasUncommittedChanges(cwd))
        throw new UserFacingError('Commit or move the changed files before switching back.')
      await git(cwd, ['switch', '--no-guess', '--no-overwrite-ignore', branch]).catch((error) => {
        throw new WorkspaceGitError(`switch back to ${branch}`, error)
      })
      return { ok: true }
    }
    return sessions.change(
      conversationId,
      'Implementation is changing. Retry this action.',
      async () => {
        if (this.agentWorks(id)) throw new UserFacingError(waitForAgent)
        const cwd = await dependencies.locateWorkItemDirectory(id)
        // Another Conversation can use the worktree without a Turn, as Review does for its checks.
        return checkouts.use(cwd, session, 'write', ({ assertCanSwitch }) => {
          assertCanSwitch()
          return savedVersions.runExclusive(id, checkOut)
        })
      }
    )
  }

  async changes(conversationId: string): Promise<ConversationReply<'implementationChanges'>> {
    const id = this.implementationItem(conversationId)
    const [cwd, item] = await Promise.all([
      this.context.dependencies.workItemDirectory(id),
      this.context.store.item(id)
    ])
    const [changes, hasUncommitted, hasNewCommits] = await Promise.all([
      repositoryChanges(cwd, item.workspace!.baseCommit),
      hasUncommittedChanges(cwd),
      hasCommitsSince(cwd, lastAcceptedCommit(item))
    ])
    return {
      ok: true,
      diff: [changes.committedDiff, changes.workingTreeDiff].filter(Boolean).join('\n'),
      hasChanges: hasUncommitted || hasNewCommits
    }
  }

  /** Commits the implementation and hands it over to Review. */
  async finish(
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<OpenConversationReply> {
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
  async applyReviewChanges(
    reviewId: string,
    { prompt, context }: Pick<TurnRequest, 'prompt' | 'context'>
  ): Promise<OpenConversationReply> {
    const { sessions } = this.context
    const { implementation } = await this.review.requireUnresolvedReview(reviewId, {
      acceptsPullRequest: true
    })
    return sessions.change(reviewId, 'Wait for the active workflow to finish.', () =>
      sessions.change(implementation.id, 'Wait for the active workflow to finish.', () =>
        this.continueLatestRun(implementation, prompt, { context })
      )
    )
  }

  /** Continues the accepted plan as a new Run with the method that is selected now. */
  async restart(session: RuntimeConversation, workItemId: string): Promise<OpenConversationReply> {
    const { sessions, store, methods, runs, checkouts, dependencies } = this.context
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
    const start = async (): Promise<OpenConversationReply> => {
      await store.updateItem(item.id, (current) =>
        changeRun(current, prior.id, (saved) =>
          saved.finishedAt
            ? saved
            : { ...saved, status: 'cancelled', finishedAt: new Date().toISOString() }
        )
      )
      methods.unblock(session.id)
      return this.startRun(
        session,
        item.id,
        run,
        `Continue the accepted Implementation Plan using this newly reviewed method. Preserve all existing workspace work. Never create commits or interact with remotes.\n\n${getCurrentAcceptedPlan(item)}`
      )
    }
    return checkouts.use(cwd, session, 'write', () => runs.claimFor(run.id, start))
  }

  private async implementFirstPlan(
    planning: RuntimeConversation,
    workItemId: string,
    proposalId: string,
    target: ConversationModelTarget,
    /** A Conversation left by an earlier attempt that failed before its Run was saved. */
    existing?: RuntimeConversation
  ): Promise<OpenConversationReply> {
    const { sessions, store, models, methods, runs, checkouts, dependencies } = this.context
    models.require(target)
    const { projectId, title } = planning.projection()
    const runId = randomUUID()
    return runs.claimFor(runId, async () => {
      const cwd = await dependencies.prepareWorkItemDirectory(workItemId, target)
      const { executionInput } = await store.item(workItemId)
      const method = await methods.prepare(planning, {
        cwd,
        slot: 'implementation',
        pinned: executionInput?.methods.implementation,
        target
      })
      await this.recordPlanAcceptance(planning, proposalId)
      const run = newRun(runId, target, { method, executionInput: structuredClone(executionInput) })
      const session =
        existing ??
        (await sessions.addForWorkItem(projectId, target, {
          workItemId,
          purpose: 'implementation',
          title: `${title} - Implementation`
        }))
      const plan = getCurrentAcceptedPlan(await store.item(workItemId))
      // The Workspace is new, so no other Conversation can be writing there.
      return checkouts.use(cwd, session, 'write', () =>
        this.startRun(
          session,
          workItemId,
          run,
          `${promptTasks.implementation} in the current Work Item Workspace. Never create commits or interact with remotes.\n\n${plan}`
        )
      )
    })
  }

  private async implementRevisedPlan(
    planning: RuntimeConversation,
    workItemId: string,
    implementation: RuntimeConversation,
    run: Run,
    proposalId: string
  ): Promise<OpenConversationReply> {
    const { store, models, methods, runs, diffs, savedVersions, checkouts, dependencies } =
      this.context
    const { target } = run.profile
    models.require(target)
    await diffs.settled(implementation.id)
    await savedVersions.settled(workItemId)
    const cwd = await dependencies.prepareWorkItemDirectory(workItemId)
    const prepare = async (): Promise<void> => {
      await methods.prepare(planning, {
        cwd,
        slot: 'implementation',
        pinned: run.executionInput?.methods.implementation ?? run.method,
        target
      })
      await this.recordPlanAcceptance(planning, proposalId)
    }
    const send = async (): Promise<OpenConversationReply> => {
      const [previous, revised] = getAcceptedPlans(await store.item(workItemId)).slice(-2)
      return this.sendAgain(
        implementation,
        workItemId,
        run,
        `The user accepted a revised Implementation Plan. Treat it as a request for follow-up changes. Compare it with the previously accepted plan and focus on the differences, preserving existing work.\n\nPrevious plan:\n${revised ? previous.content : '(none)'}\n\nRevised plan:\n${(revised ?? previous).content}`
      )
    }
    return checkouts.use(cwd, implementation, 'write', () =>
      runs.continue(implementation, workItemId, run, send, prepare)
    )
  }

  /** Saves the acceptance of a proposal after checking that it is still the current one. */
  private async recordPlanAcceptance(
    planning: RuntimeConversation,
    proposalId: string
  ): Promise<void> {
    const { store, sessions } = this.context
    const { workItemId } = planning.projection()
    await store.update((state) => {
      const item = state.workItems.find(({ id }) => id === workItemId)
      if (!item?.assistanceMode) throw new UserFacingError('Assisted Work Item was not found.')
      const conversation = planning.projection()
      const problem = proposalProblem(conversation, item, proposalId)
      if (problem) throw new UserFacingError(problem)
      const proposal = getPlanningProposal(conversation, item)!
      const accepted = appendToTimeline(item, {
        type: 'implementation_plan_accepted',
        description: 'Implementation Plan accepted.',
        payload: {
          content: proposal.content,
          proposalId: proposal.id,
          version: getAcceptedPlans(item).length + 1
        }
      })
      return {
        ...state,
        workItems: state.workItems.map((other) => (other.id === item.id ? accepted : other))
      }
    })
    await sessions.announce(planning)
  }

  /** Saves a new Run, whose slot the caller holds, and starts its first Turn. */
  private async startRun(
    session: RuntimeConversation,
    workItemId: string,
    run: Run,
    prompt: string
  ): Promise<OpenConversationReply> {
    const { store, sessions, runs, dependencies } = this.context
    try {
      const cwd = await dependencies.prepareWorkItemDirectory(workItemId)
      await store.update((state) => {
        const item = state.workItems.find(({ id }) => id === workItemId)
        if (!item?.workspace || !getCurrentAcceptedPlan(item))
          throw new UserFacingError('Work Item is no longer ready for Implementation.')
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
          ...state,
          workItems: state.workItems.map((other) => (other.id === workItemId ? started : other))
        }
      })
      runs.startDeadline(session, workItemId, run)
      await this.send(session, workItemId, cwd, run, prompt)
      return await sessions.reply(session)
    } catch (error) {
      await runs.abandon(workItemId, run.id, error)
      throw error
    }
  }

  private async continueLatestRun(
    session: RuntimeConversation,
    prompt: string,
    options: MessageOptions = {}
  ): Promise<OpenConversationReply> {
    const { sessions, models, runs, diffs, savedVersions, checkouts, dependencies } = this.context
    const { workItemId, implementationRun: run } = await sessions.describe(session.projection())
    if (!workItemId || !run) throw new UserFacingError('Implementation cannot be retried now.')
    models.require(run.profile.target)
    await diffs.settled(session.id)
    await savedVersions.settled(workItemId)
    const cwd = await dependencies.workItemDirectory(workItemId)
    return checkouts.use(cwd, session, 'write', () =>
      runs.continue(session, workItemId, run, () =>
        this.sendAgain(session, workItemId, run, prompt, options)
      )
    )
  }

  /** Sends another Turn of a Run in the Workspace it already has. */
  private async sendAgain(
    session: RuntimeConversation,
    workItemId: string,
    run: Run,
    prompt: string,
    options: MessageOptions = {}
  ): Promise<OpenConversationReply> {
    const { sessions, dependencies } = this.context
    const cwd = await dependencies.workItemDirectory(workItemId)
    await this.send(session, workItemId, cwd, run, prompt, options)
    return sessions.reply(session)
  }

  private async send(
    session: RuntimeConversation,
    workItemId: string,
    cwd: string,
    run: Run,
    prompt: string,
    {
      permission = session.projection().permission ?? 'allowAll',
      rememberPermission = false,
      context
    }: MessageOptions = {}
  ): Promise<void> {
    const { store, models, methods, runs, diffs, dependencies } = this.context
    runs.describe(run.id, () => session.work('implementing', run.profile.target.providerId))
    const capabilities = models.find(run.profile.target)?.capabilities
    const readSkills = methods.skillsReader(session, cwd, run.profile.target)
    const method = await methods.prepare(session, {
      cwd,
      readSkills,
      slot: 'implementation',
      pinned:
        run.executionInput?.methods.implementation ??
        run.method ??
        emptySkillMethod('implementation')
    })
    const continuity = await implementationContinuity(
      store,
      await store.item(workItemId),
      run.id,
      cwd
    )
    const before = await snapshotTree(cwd)
    await session.send({
      prompt,
      context,
      cwd,
      connect: dependencies.connect,
      permission,
      rememberPermission,
      promptOrigin: 'injected',
      run: { id: run.id, target: run.profile.target },
      ...methods.turnOptions(session, method, readSkills),
      executionInput: run.executionInput,
      ...continuity,
      developerInstructions: implementationConversationInstructions,
      contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens
    })
    diffs.track(session, cwd, before)
  }

  private async acceptChanges(
    session: RuntimeConversation,
    requestedTarget?: ConversationModelTarget
  ): Promise<OpenConversationReply> {
    const { sessions, store, models, runs, diffs, savedVersions, dependencies } = this.context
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
    await savedVersions.runExclusive(workItemId, async () => {
      const item = await store.item(workItemId)
      const project = await store.project(item.projectId)
      if (!item.workspace) throw new UserFacingError('Work Item Workspace is unavailable.')
      const cwd = await dependencies.workItemDirectory(workItemId)
      if ((await currentBranch(cwd)) !== item.workspace.branch)
        throw new UserFacingError('Return to the implementation primary branch before accepting.')
      const [hasUncommitted, hasNewCommits] = await Promise.all([
        hasUncommittedChanges(cwd),
        hasCommitsSince(cwd, lastAcceptedCommit(item))
      ])
      const uncommittedFiles = hasUncommitted
        ? await filesInTreeDiff(cwd, await snapshotTree(cwd))
        : []
      if (!uncommittedFiles.length && !hasNewCommits)
        throw new UserFacingError('There are no changes to accept.')
      let commit: string
      let message: string
      if (uncommittedFiles.length) {
        const target = models.commitMessages ?? run.profile.target
        runs.claim(run.id)
        runs.describe(run.id, () => session.work('committing', target.providerId))
        try {
          const committed = await commitWorkspace({
            cwd,
            project,
            target,
            dependencies,
            subject: 'implementation changes',
            retry: 'Review the changes and accept again.',
            beforeSave: dependencies.beforeSave
          })
          commit = committed.commit
          message = committed.message
        } finally {
          runs.release(run.id)
        }
      } else {
        commit = await headCommit(cwd)
        const headMessage = await commitMessageOf(cwd, commit)
        message = headMessage ? headMessage.slice(0, 10_000) : 'Implementation accepted.'
      }
      const changes = await acceptedChanges(cwd, item.workspace.baseCommit, commit)
      await this.recordAcceptance(workItemId, conversation, run, { commit, message }, changes)
      await this.onAccepted?.(session.id)
    })
    await sessions.announce(session)
    return sessions.reply(await this.review.start(conversation, reviewTarget))
  }

  private async recordAcceptance(
    workItemId: string,
    conversation: Conversation,
    run: Run,
    committed: { commit: string; message: string },
    changes: WorkspaceChanges
  ): Promise<void> {
    const turns = conversation.turns.filter(({ runId }) => runId === run.id)
    const output = turns.at(-1)?.assistantText ?? ''
    const acceptedAt = new Date().toISOString()
    await this.context.store.updateItem(workItemId, (item) =>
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

const waitForAgent = 'Wait for the agent to finish first.'
const noBranch = (recorded: string): string =>
  `The worktree is not on a branch. Check out ${recorded} there first.`

/** Whether an idle implementation can be accepted, or why not. */
function changeStatus(
  { branch, changeSet, tooLarge, unsavedFiles }: WorkspaceChangeState,
  recorded: string,
  agentWorks: boolean
): ChangeStatus {
  if (!branch) return { state: 'unavailable', reason: noBranch(recorded) }
  if (branch !== recorded) {
    const files = `${unsavedFiles} changed ${unsavedFiles === 1 ? 'file' : 'files'}`
    const dirty = unsavedFiles ? `Commit or move ${files} on ${branch} first.` : null
    return {
      state: 'unavailable',
      reason: `The worktree is on ${branch} instead of ${recorded}.`,
      otherBranch: { current: branch, recorded, blocker: agentWorks ? waitForAgent : dirty }
    }
  }
  if (!newChanges(changeSet).length) return { state: 'none' }
  if (tooLarge) {
    const largest = changeSet.files.toSorted((a, b) => b.sizeBytes - a.sizeBytes)[0]
    return {
      state: 'unavailable',
      reason: `Git returned more than 10 MB of changes. The largest changed file now is ${largest.path}. Unstage a large new file, or commit a smaller version, then check again.`
    }
  }
  return { state: 'ready' }
}

function lastAcceptedCommit(item: WorkItemData): string {
  const current = getCurrentWorkItemTimeline(item.timeline)
  const accepted = current.findLast(
    (
      entry
    ): entry is Extract<
      WorkItemTimelineEntry,
      { type: 'implementation_accepted' | 'review_prepared' }
    > => entry.type === 'implementation_accepted' || entry.type === 'review_prepared'
  )
  return accepted?.payload?.commit ?? item.workspace!.baseCommit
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

function actionLedger(turns: Conversation['turns']): Run['actionLedger'] {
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
      `Implementation commit ${commit} was created, but Cubit could not finish acceptance. Do not retry acceptance until the commit and workspace have been inspected. ${error instanceof WorkspaceGitError ? error.message : 'Check the repository.'}`,
      { cause: error }
    )
  }
}
