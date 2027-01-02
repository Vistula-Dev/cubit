import { trackWorkItemOperation } from '../../workItems/workItemCommands.ts'
import type { ConversationModelTarget } from '../../../shared/modelTargets.ts'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getAttachmentPolicy } from '../../../shared/attachmentPolicy.ts'
import type { CheckResult, ProjectCheck } from '../../../shared/workItems/checks.ts'
import type {
  Conversation,
  ConversationPermission,
  ConversationReply,
  OpenConversationReply,
  ConversationRequest
} from '../../../shared/conversations.ts'
import type { Run } from '../../../shared/workItems/runs.ts'
import { getCurrentAcceptedPlan } from '../../../shared/workItems/planning.ts'
import type { Project, WorkItemData, WorkItemWorkspace } from '../../../shared/projects.ts'
import {
  getReviewChecks,
  getReviewMessage,
  reviewChangeRequestReasons,
  type ReviewChangeRequestReason
} from '../../../shared/workItems/review.ts'
import { readReviewVerdict, type ReviewVerdict } from '../../../shared/workItems/reviewVerdict.ts'
import { getWorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'
import type { WorkItemTimelineEntryInput } from '../../../shared/workItems/workItemTimeline.ts'
import {
  buildReviewPrompt,
  reviewConversationInstructions
} from '../prompts/reviewConversationPrompt.ts'
import { CheckRunner } from '../../checks/CheckRunner.ts'
import { discoverProjectStandards, resolveStandardFile } from '../../projects/projectStandards.ts'
import { currentBranch, headCommit } from '../../repository/git.ts'
import {
  hasUncommittedChanges,
  repositoryChanges,
  snapshotTree
} from '../../repository/workspaceChanges.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
import {
  appendToTimeline,
  appendToTimelineAt,
  changeRun,
  newRun
} from '../../workItems/WorkItemRuns.ts'
import { generateReviewChanges } from './generateReviewChanges.ts'
import { mergeLocalReview } from './mergeLocalReview.ts'
import { projectDelivery } from '../../projects/projectDelivery.ts'
import type { RuntimeConversation } from '../RuntimeConversation.ts'
import { startOnBranch } from '../turnBranch.ts'
import { commitWorkspace } from './commitWorkspace.ts'
import { withoutLargeDiff } from '../continuationRecords.ts'
import { workspaceProgress } from './stageContinuity.ts'
import type { WorkflowContext } from './WorkflowContext.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>

interface FinishedReview {
  session: RuntimeConversation
  conversation: Conversation
  run: Run
  item: WorkItemData
  workspace: WorkItemWorkspace
  project: Project
}

/** Checks accepted implementations, reports on them and completes Work Items. */
export class ReviewWorkflow {
  private readonly controllers = new Map<string, AbortController>()
  private readonly tasks = new Map<string, Promise<void>>()
  private readonly draftControllers = new Map<string, AbortController>()
  private readonly draftTasks = new Map<string, Promise<unknown>>()
  private readonly checkRunner = new CheckRunner()
  private readonly context: WorkflowContext

  constructor(context: WorkflowContext) {
    this.context = context
  }

  cancel(conversationId: string): void {
    this.controllers.get(conversationId)?.abort()
    this.cancelChanges(conversationId)
  }

  /** Stops only an in-flight change-request draft for this Review Conversation. */
  cancelChanges(conversationId: string): void {
    this.draftControllers.get(conversationId)?.abort()
  }

  isStarting(conversationId: string): boolean {
    return this.tasks.has(conversationId)
  }

  async flush(): Promise<void> {
    for (const controller of this.controllers.values()) controller.abort()
    for (const controller of this.draftControllers.values()) controller.abort()
    await Promise.allSettled([...this.tasks.values(), ...this.draftTasks.values()])
  }

  /** Runs the Project checks and then the first Turn of a new Review Run in the background. */
  async start(source: Conversation, target: ConversationModelTarget): Promise<RuntimeConversation> {
    const { sessions, store, runs } = this.context
    const { workItemId } = source
    if (!workItemId) throw new UserFacingError('Conversation is not bound to a Work Item.')
    const run = newRun(randomUUID(), target)
    return runs.claimFor(run.id, async () => {
      const session =
        sessions.forWorkItem(workItemId, 'review') ??
        (await sessions.addForWorkItem(source.projectId, target, {
          workItemId,
          purpose: 'review',
          title: `${source.title.replace(/ - Implementation$/, '')} - Review`
        }))
      await store.updateItem(workItemId, (item) =>
        appendToTimeline(
          {
            ...item,
            reviewRuns: [
              ...item.reviewRuns.map((previous) =>
                previous.finishedAt
                  ? previous
                  : { ...previous, status: 'completed' as const, finishedAt: run.startedAt }
              ),
              run
            ]
          },
          { type: 'review_requested', agentRunId: run.id, description: 'Review requested.' }
        )
      )
      runs.describe(run.id, () => session.work('checking', null))
      sessions.beginChange(session.id)
      const controller = new AbortController()
      this.controllers.set(session.id, controller)
      const task = this.checkAndReport(session, workItemId, run, controller.signal)
        .catch(reportUnexpectedError)
        .finally(() => {
          sessions.endChange(session.id)
          this.controllers.delete(session.id)
          this.tasks.delete(session.id)
        })
      this.tasks.set(session.id, task)
      return session
    })
  }

  /** Continues the Review Conversation with a message from the user. */
  async followUp(
    session: RuntimeConversation,
    request: SendRequest,
    remember: boolean
  ): Promise<OpenConversationReply> {
    const { sessions, store, models, runs, checkouts, directories } = this.context
    const conversation = await sessions.describe(session.projection())
    const { reviewRun: run, workItemId } = conversation
    if (!workItemId || !run || conversation.turns.at(-1)?.runId !== run.id)
      throw new UserFacingError('Retry Review before continuing.')
    const item = await store.item(workItemId)
    assertInReview(item, 'Accept implementation before continuing Review.')
    const permission = request.permission ?? conversation.permission ?? 'allowAll'
    if (permission === 'restricted')
      throw new UserFacingError('Review requires workspace-write access.')
    if (request.branch && request.branch !== item.workspace?.branch)
      throw new UserFacingError('Review must stay on the Work Item branch.')
    models.require(run.profile.target)
    const { checkoutBranch } = request
    const cwd = await directories.forWorkItemMessage(workItemId, checkoutBranch)
    await checkouts.use(cwd, session, 'write', (use) =>
      startOnBranch(
        store,
        {
          cwd,
          branch: checkoutBranch === undefined ? undefined : item.workspace?.branch,
          seenBranch: checkoutBranch,
          confirmed: false,
          item,
          workItemBranchOnly: true
        },
        use,
        async () => {},
        () =>
          runs.continue(session, workItemId, run, () =>
            this.send(session, run, request, permission, remember && Boolean(request.permission))
          )
      )
    )
    return sessions.reply(session)
  }

  async retry(
    conversationId: string,
    expectedTurnId?: string | null
  ): Promise<OpenConversationReply> {
    const { sessions, store, models } = this.context
    const session = sessions.get(conversationId)
    const conversation = session?.projection()
    if (
      !session ||
      !conversation?.workItemId ||
      conversation.purpose !== 'review' ||
      session.active ||
      sessions.isChanging(conversationId)
    )
      throw new UserFacingError('Review cannot restart now.')
    if (expectedTurnId !== undefined && (conversation.turns.at(-1)?.id ?? null) !== expectedTurnId)
      throw new UserFacingError('Review already continued in another window.')
    assertInReview(
      await store.item(conversation.workItemId),
      'Accept implementation before reviewing.'
    )
    const { target } = conversation
    if (!target) throw new UserFacingError('The Review Model Target is unavailable.')
    models.require(target)
    return sessions.reply(await this.start(conversation, target))
  }

  /** A finished Review that still asks for changes, with the implementation that must make them. */
  async requireUnresolvedReview(conversationId: string): Promise<{
    review: FinishedReview
    implementation: RuntimeConversation
    reasons: ReviewChangeRequestReason[]
  }> {
    const { sessions, dependencies } = this.context
    const review = await this.requireFinishedReview(
      conversationId,
      'Finish the Review report before generating implementation changes.'
    )
    const pullRequestConflict = (await dependencies.hasPullRequestConflict?.(review.item)) ?? false
    const reasons = reviewChangeRequestReasons(
      review.conversation,
      review.item,
      pullRequestConflict
    )
    if (reasons.length === 0)
      throw new UserFacingError('Review has no unresolved implementation changes.')
    const implementation = sessions.forWorkItem(review.item.id, 'implementation')
    if (!implementation || review.item.implementationRuns.at(-1)?.status !== 'completed')
      throw new UserFacingError('The accepted implementation conversation is unavailable.')
    if (
      review.session.active ||
      implementation.active ||
      sessions.isChanging(conversationId) ||
      sessions.isChanging(implementation.id)
    )
      throw new UserFacingError('Wait for the active workflow to finish.')
    return { review, implementation, reasons }
  }

  /** Writes a prompt that asks the implementation for the unresolved changes. */
  async generateChanges(
    conversationId: string
  ): Promise<ConversationReply<'generateReviewChanges'>> {
    const { models, runs, dependencies } = this.context
    const { review, implementation, reasons } = await this.requireUnresolvedReview(conversationId)
    const { conversation, run, item, project } = review
    const { target } = run.profile
    models.require(target)
    const task = this.exclusively(
      [conversationId, implementation.id],
      run.id,
      async (signal) => {
        runs.describe(run.id, () => review.session.work('generating', target.providerId))
        return generateReviewChanges(
          {
            projectId: item.projectId,
            cwd: await dependencies.workItemDirectory(item.id),
            target,
            connect: dependencies.connect,
            signal
          },
          {
            workItem: item,
            plan: getCurrentAcceptedPlan(item),
            review: conversation,
            checks: getReviewChecks(item.timeline),
            pullRequestConflict: reasons.includes('pullRequestConflict'),
            standardsFiles:
              project.standardsFiles ?? (await discoverProjectStandards(project.repositoryLocation))
          }
        )
      },
      this.draftControllers
    )
    this.draftTasks.set(conversationId, task)
    try {
      const implementationChangePrompt = await task
      return { ok: true, implementationChangePrompt }
    } finally {
      if (this.draftTasks.get(conversationId) === task) this.draftTasks.delete(conversationId)
    }
  }

  /**
   * Commits and verifies the changes made during Review. They then wait for a pull request, or
   * are merged into the source branch if the Project has no GitHub remote.
   */
  async finalize(
    conversationId: string,
    outcome: 'pullRequest' | 'merge'
  ): Promise<OpenConversationReply> {
    const { sessions, dependencies } = this.context
    const session = sessions.get(conversationId)
    if (!session || session.active || sessions.isChanging(conversationId))
      throw new UserFacingError('Wait for Review to finish.')
    const review = await this.requireFinishedReview(
      conversationId,
      'Finish the Review report before continuing.'
    )
    const delivery = projectDelivery(await this.context.store.project(review.item.projectId))
    if (!delivery)
      throw new UserFacingError('Choose delivery in Project settings before continuing.')
    const cwd = await dependencies.workItemDirectory(review.item.id)
    if ((outcome === 'merge') !== (delivery === 'local'))
      throw new UserFacingError(
        'The Project delivery setting changed. Return to Review and try again.'
      )
    if (outcome === 'pullRequest') {
      if (!dependencies.verifyPullRequestConnection)
        throw new UserFacingError('Connect this Project to GitHub in Project settings.')
      await dependencies.verifyPullRequestConnection(review.item.projectId)
    }
    await this.exclusively([conversationId], review.run.id, async (signal) => {
      const assertDelivery = async (): Promise<void> => {
        if (projectDelivery(await this.context.store.project(review.item.projectId)) !== delivery)
          throw new UserFacingError(
            'The Project delivery setting changed. Return to Review and try again.'
          )
      }
      await assertDelivery()
      const commit = await this.commitAndVerify(review, cwd, signal)
      await assertDelivery()
      const changes = await repositoryChanges(cwd, review.workspace.baseCommit)
      if (outcome === 'merge')
        await mergeLocalReview(
          await dependencies.executionDirectory(review.item.projectId),
          review.workspace.sourceBranch,
          commit,
          assertDelivery
        )
      const acceptedAt = new Date().toISOString()
      const output = getReviewMessage(review.conversation.turns.at(-1)!.assistantText)
      const entries: WorkItemTimelineEntryInput[] = [
        {
          type: 'review_prepared',
          agentRunId: review.run.id,
          description: 'Review changes committed and checks completed.',
          payload: { commit, output }
        }
      ]
      if (outcome === 'merge')
        entries.push({
          type: 'task_completed',
          description: 'Implementation accepted after Review.'
        })
      await this.context.store.updateItem(review.item.id, (item) =>
        changeRun(appendToTimelineAt(item, acceptedAt, ...entries), review.run.id, (run) => ({
          ...run,
          status: 'completed',
          finishedAt: acceptedAt,
          stageResult: { content: output, ...changes, acceptedAt }
        }))
      )
      await sessions.announce(session)
      if (outcome === 'pullRequest') dependencies.emitPublicationChanged?.()
    })
    return sessions.reply(session)
  }

  private async requireFinishedReview(
    conversationId: string,
    message: string
  ): Promise<FinishedReview> {
    const { sessions, store } = this.context
    const session = sessions.get(conversationId)
    const conversation = session && (await sessions.describe(session.projection()))
    const run = conversation?.reviewRun
    const turn = conversation?.turns.at(-1)
    if (
      !session ||
      !conversation?.workItemId ||
      conversation.purpose !== 'review' ||
      !run ||
      turn?.status !== 'completed' ||
      turn.runId !== run.id
    )
      throw new UserFacingError(message)
    const item = await store.item(conversation.workItemId)
    assertInReview(item, 'This Work Item is not in Review.')
    if (!item.workspace) throw new UserFacingError('Work Item Workspace is unavailable.')
    const project = await store.project(item.projectId)
    return { session, conversation, run, item, workspace: item.workspace, project }
  }

  /** Holds the Run slot and the Conversations while an operation that can be cancelled runs. */
  private async exclusively<T>(
    conversationIds: [string, ...string[]],
    runId: string,
    operation: (signal: AbortSignal) => Promise<T>,
    controllers: Map<string, AbortController> = this.controllers
  ): Promise<T> {
    const { sessions, runs } = this.context
    runs.claim(runId)
    const controller = new AbortController()
    controllers.set(conversationIds[0], controller)
    for (const id of conversationIds) sessions.beginChange(id)
    try {
      return await operation(controller.signal)
    } finally {
      for (const id of conversationIds) sessions.endChange(id)
      controllers.delete(conversationIds[0])
      runs.release(runId)
    }
  }

  private async checkAndReport(
    session: RuntimeConversation,
    workItemId: string,
    run: Run,
    signal: AbortSignal
  ): Promise<void> {
    const { sessions, store, runs, checkouts, dependencies } = this.context
    try {
      await sessions.announce(session)
      const { checks } = await store.project(session.projectId)
      const cwd = await dependencies.workItemDirectory(workItemId)
      // The checks also have to see the files that the Review reads.
      await checkouts.use(cwd, session, 'write', async () => {
        await trackWorkItemOperation(workItemId, () =>
          this.runChecks(workItemId, run.id, checks, cwd, signal)
        )
        if (signal.aborted) throw new UserFacingError('Review interrupted during automated checks.')
        await this.record(workItemId, {
          type: 'review_started',
          agentRunId: run.id,
          description: 'Review started.'
        })
        runs.startDeadline(session, workItemId, run)
        await this.send(session, run)
      })
    } catch (error) {
      await runs.abandon(workItemId, run.id, error)
      await sessions.announce(session)
    }
  }

  private async commitAndVerify(
    { session, item, workspace, project, run }: FinishedReview,
    cwd: string,
    signal: AbortSignal
  ): Promise<string> {
    const { models, runs, dependencies } = this.context
    const target = models.commitMessages ?? run.profile.target
    runs.describe(run.id, () => session.work('committing', target.providerId))
    if ((await currentBranch(cwd)) !== workspace.branch)
      throw new UserFacingError('Return to the Work Item branch before completing Review.')
    if (await hasUncommittedChanges(cwd))
      await commitWorkspace({
        cwd,
        project,
        target,
        dependencies,
        subject: 'Review changes',
        retry: 'Retry Review completion.',
        beforeSave: dependencies.beforeSave
      })
    const tree = await snapshotTree(cwd)
    runs.describe(run.id, () => session.work('checking', null))
    await trackWorkItemOperation(item.id, () =>
      this.runChecks(item.id, run.id, project.checks, cwd, signal)
    )
    if (signal.aborted) throw new UserFacingError('Review verification interrupted.')
    if (tree !== (await snapshotTree(cwd)) || (await hasUncommittedChanges(cwd)))
      throw new UserFacingError(
        'Checks changed files. Inspect the changes and retry to commit and verify them.'
      )
    return headCommit(cwd)
  }

  private async send(
    session: RuntimeConversation,
    run: Run,
    request?: SendRequest,
    permission?: ConversationPermission,
    rememberPermission = false
  ): Promise<void> {
    const { store, models, runs, dependencies } = this.context
    runs.describe(run.id, () => session.work('reviewing', run.profile.target.providerId))
    const conversation = session.projection()
    const nextPermission = permission ?? conversation.permission ?? 'allowAll'
    const item = await store.item(conversation.workItemId)
    const cwd = await dependencies.workItemDirectory(item.id)
    const { workspace } = item
    if (!workspace || (await currentBranch(cwd)) !== workspace.branch)
      throw new UserFacingError('Return to the Work Item branch before reviewing.')
    const results = checkResults(item)
    const directory = await mkdtemp(join(tmpdir(), 'cubit-review-'))
    const discard = (): Promise<void> => rm(directory, { recursive: true, force: true })
    try {
      const contextFile = join(directory, 'context.json')
      const prompt = request
        ? `${request.prompt}\n\nCurrent review evidence (including prior conversations and check outputs, excluding large historical diffs): ${JSON.stringify(contextFile)}`
        : buildReviewPrompt({
            workItem: item,
            plan: getCurrentAcceptedPlan(item),
            changedFiles: (await repositoryChanges(cwd, workspace.baseCommit)).changedFiles,
            results,
            contextFile
          })
      const capabilities = models.find(run.profile.target)?.capabilities
      await session.send({
        prompt,
        cwd,
        connect: dependencies.connect,
        permission: nextPermission,
        rememberPermission,
        run: { id: run.id, target: run.profile.target },
        ...(request ? {} : { promptOrigin: 'injected' }),
        developerInstructions: reviewConversationInstructions,
        concludeReview: (answer) => readVerdictOfWorktree(answer, cwd),
        validateContext: async () => {
          const current = await store.item(item.id)
          assertInReview(current, 'Accept implementation before reviewing.')
          const latest = current.reviewRuns.at(-1)
          if (latest?.id !== run.id || latest.finishedAt)
            throw new UserFacingError('The Review changed before the Turn could start. Retry it.')
          if ((await currentBranch(cwd)) !== workspace.branch)
            throw new UserFacingError('Return to the Work Item branch before reviewing.')
          await this.writeEvidence(contextFile, current, conversation, cwd)
        },
        stageRecord: async () => {
          const current = await store.item(item.id)
          return JSON.stringify({
            stage: 'review',
            run: run.id,
            workItem: { name: current.name, description: current.description },
            acceptedPlan: getCurrentAcceptedPlan(current),
            workspace: {
              branch: workspace.branch,
              ...(await workspaceProgress(cwd, workspace.baseCommit))
            },
            checks: checkResults(current).map(
              ({ checkId, name, command, outcome, finishedAt }) => ({
                checkId,
                name,
                command,
                outcome,
                finishedAt
              })
            ),
            evidenceFile: contextFile
          })
        },
        contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens,
        context: request?.context,
        attachments: request?.attachments,
        attachmentPolicy: getAttachmentPolicy(capabilities)
      })
      void session.whenFinished().finally(discard).catch(reportUnexpectedError)
    } catch (error) {
      await discard().catch(reportUnexpectedError)
      throw error
    }
  }

  /** Collects what a Review relies on from its sources, never from what a session remembers. */
  private async writeEvidence(
    path: string,
    item: WorkItemData,
    review: Conversation,
    cwd: string
  ): Promise<void> {
    const { store } = this.context
    const { conversations } = await store.state()
    const evidence = {
      standards: await readStandards(await store.project(item.projectId), cwd),
      checks: getReviewChecks(item.timeline).map(({ check }) => check),
      results: checkResults(item),
      priorReview: review.turns.map(withoutLargeDiff),
      conversations: conversations
        .filter(({ workItemId, purpose }) => workItemId === item.id && purpose !== 'review')
        .map((record) => ({ ...record, turns: record.turns.map(withoutLargeDiff) }))
    }
    await writeFile(path, JSON.stringify(evidence))
  }

  private async runChecks(
    workItemId: string,
    runId: string,
    checks: readonly ProjectCheck[],
    cwd: string,
    signal: AbortSignal
  ): Promise<void> {
    await this.record(workItemId, {
      agentRunId: runId,
      type: 'checks_started',
      payload: [...checks],
      description: `Running ${checks.length} Project check${checks.length === 1 ? '' : 's'}.`
    })
    const totals = { successful: 0, failed: 0, cancelled: 0 }
    for (const check of checks) {
      await this.record(workItemId, {
        agentRunId: runId,
        type: 'check_started',
        description: `Running ${check.name}.`.slice(0, 300),
        payload: check
      })
      const result = await this.checkRunner.run(check, cwd, signal)
      const passed = result.outcome === 'pass'
      totals[passed ? 'successful' : result.outcome === 'cancelled' ? 'cancelled' : 'failed']++
      await this.record(workItemId, {
        agentRunId: runId,
        type: passed ? 'check_successful' : 'check_failed',
        description: `${check.name}: ${result.outcome}.`,
        payload: result
      })
    }
    await this.record(workItemId, {
      agentRunId: runId,
      type: 'checks_complete',
      description: `Checks complete: ${totals.successful} successful, ${totals.failed} failed, ${totals.cancelled} cancelled.`,
      payload: totals
    })
  }

  private async record(workItemId: string, entry: WorkItemTimelineEntryInput): Promise<void> {
    const { store, sessions } = this.context
    await store.updateItem(workItemId, (item) => appendToTimeline(item, entry))
    await sessions.announceWhere((conversation) => conversation.workItemId === workItemId)
  }
}

/** The verdict of an answer, with the state of the worktree that it was given for. */
async function readVerdictOfWorktree(
  answer: string,
  cwd: string
): Promise<ReviewVerdict | undefined> {
  const outcome = readReviewVerdict(answer)
  if (!outcome) return undefined
  const [commit, tree] = await Promise.all([headCommit(cwd), snapshotTree(cwd)])
  return { outcome, recordedAt: new Date().toISOString(), commit, tree }
}

function checkResults(item: WorkItemData): CheckResult[] {
  return getReviewChecks(item.timeline).flatMap(({ result }) => (result ? [result] : []))
}

function assertInReview(item: WorkItemData, message: string): void {
  if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
    throw new UserFacingError(message)
}

/** Reads the standards of a Project. Unreadable files are reported so that Review can say so. */
async function readStandards(
  project: Project,
  cwd: string
): Promise<Array<{ path: string } & ({ content: string } | { error: string })>> {
  const paths = project.standardsFiles ?? (await discoverProjectStandards(cwd))
  return Promise.all(
    paths.map(async (path) => {
      try {
        return { path, content: await readFile(await resolveStandardFile(cwd, path), 'utf8') }
      } catch (error) {
        return { path, error: userMessage(error, 'The standards file could not be read.') }
      }
    })
  )
}
