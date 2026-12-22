import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getAttachmentPolicy } from '../../../shared/attachmentPolicy.ts'
import type { ProjectCheck } from '../../../shared/checks.ts'
import type {
  Conversation,
  ConversationModelTarget,
  ConversationReply,
  ConversationRequest
} from '../../../shared/conversations.ts'
import type { ImplementationRun } from '../../../shared/implementationRuns.ts'
import { approvedImplementationPlan } from '../../../shared/planning.ts'
import type { Project, WorkItemData } from '../../../shared/projects.ts'
import { getReviewChecks, reviewNeedsImplementationChanges } from '../../../shared/review.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import type { WorkItemTimelineEntryInput } from '../../../shared/workItemTimeline.ts'
import {
  buildReviewPrompt,
  reviewConversationInstructions
} from '../../agents/reviewConversationPrompt.ts'
import { CheckRunner } from '../../checks/CheckRunner.ts'
import { GitHubWorkspace } from '../../repository/GitHubWorkspace.ts'
import { discoverProjectStandards, resolveStandardFile } from '../../projects/projectStandards.ts'
import { currentBranch, headCommit } from '../../repository/git.ts'
import {
  hasUncommittedChanges,
  repositoryChanges,
  snapshotTree
} from '../../repository/workspaceChanges.ts'
import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import { appendToTimeline, changeRun, newRun } from '../../workItems/WorkItemRuns.ts'
import { generateReviewChanges } from '../generateReviewChanges.ts'
import { mergeLocalReview } from '../mergeLocalReview.ts'
import type { RuntimeConversation } from '../../providers/RuntimeConversation.ts'
import { commitWorkspace } from './commitWorkspace.ts'
import type { WorkflowContext } from './WorkflowContext.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>

const failureFallback = 'The Review agent could not start. Check its provider.'

interface FinishedReview {
  session: RuntimeConversation
  conversation: Conversation
  run: ImplementationRun
  item: WorkItemData
  project: Project
}

/** Checks accepted implementations, reports on them and completes Work Items. */
export class ReviewWorkflow {
  private readonly controllers = new Map<string, AbortController>()
  private readonly tasks = new Map<string, Promise<void>>()
  private readonly checkRunner = new CheckRunner()
  private readonly context: WorkflowContext

  constructor(context: WorkflowContext) {
    this.context = context
  }

  cancel(conversationId: string): void {
    this.controllers.get(conversationId)?.abort()
  }

  async flush(): Promise<void> {
    for (const controller of this.controllers.values()) controller.abort()
    await Promise.all(this.tasks.values())
  }

  /** Runs the Project checks and then the first Turn of a new Review Run in the background. */
  async start(source: Conversation, target: ConversationModelTarget): Promise<RuntimeConversation> {
    const { sessions, store, runs } = this.context
    const workItemId = source.workItemId!
    const run = newRun(randomUUID(), target)
    runs.claim(run.id)
    try {
      const session =
        sessions.forWorkItem(workItemId, 'review') ??
        (await sessions.addForWorkItem(source.projectId, target, {
          workItemId,
          purpose: 'review',
          title: `${source.title.replace(/ - Implementation$/, '')} - Review`
        }))
      await store.change(workItemId, (item) =>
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
      sessions.beginChange(session.id)
      await sessions.announce(session)
      const controller = new AbortController()
      this.controllers.set(session.id, controller)
      const task = this.checkAndReport(session, run, controller.signal)
        .catch(() => undefined)
        .finally(() => {
          sessions.endChange(session.id)
          this.controllers.delete(session.id)
          this.tasks.delete(session.id)
        })
      this.tasks.set(session.id, task)
      return session
    } catch (error) {
      runs.release(run.id)
      throw error
    }
  }

  /** Continues the Review Conversation with a message from the user. */
  async followUp(session: RuntimeConversation, request: SendRequest): Promise<ConversationReply> {
    const { sessions, store, models, runs } = this.context
    const conversation = await sessions.describe(session.projection())
    const { reviewRun: run, workItemId } = conversation
    if (!workItemId || !run || conversation.turns.at(-1)?.runId !== run.id)
      throw new UserFacingError('Retry Review before continuing.')
    const item = await store.item(workItemId)
    assertInReview(item, 'Accept implementation before continuing Review.')
    if (request.permission === 'restricted')
      throw new UserFacingError('Review requires workspace-write access.')
    if (request.branch && request.branch !== item.workspace?.branch)
      throw new UserFacingError('Review must stay on the Work Item branch.')
    models.require(run.profile.target)
    runs.claim(run.id)
    try {
      await runs.reopen(session, workItemId, run)
      await this.send(session, run, request)
      return await sessions.reply(session)
    } catch (error) {
      await runs.abandon(workItemId, run.id, userMessage(error, failureFallback))
      throw error
    }
  }

  async retry(conversationId: string): Promise<ConversationReply> {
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
    assertInReview(
      await store.item(conversation.workItemId),
      'Accept implementation before reviewing.'
    )
    const target = conversation.target!
    models.require(target)
    return sessions.reply(await this.start(conversation, target))
  }

  /** Runs the checks again by restarting the Review of the same Work Item. */
  async rerunChecks(conversationId: string): Promise<ConversationReply> {
    const { sessions } = this.context
    const workItemId = sessions.get(conversationId)?.projection().workItemId
    const review = workItemId && sessions.forWorkItem(workItemId, 'review')
    if (!review) throw new UserFacingError('Accept implementation before rerunning Review checks.')
    return this.retry(review.id)
  }

  /** A finished Review that still asks for changes, with the implementation that must make them. */
  async unresolved(
    conversationId: string
  ): Promise<{ review: FinishedReview; implementation: RuntimeConversation }> {
    const { sessions } = this.context
    const review = await this.finished(
      conversationId,
      'Finish the Review report before generating implementation changes.'
    )
    if (!reviewNeedsImplementationChanges(review.conversation))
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
    return { review, implementation }
  }

  /** Writes a prompt that asks the implementation for the unresolved changes. */
  async generateChanges(
    conversationId: string
  ): Promise<ConversationReply<'generateReviewChanges'>> {
    const { models, dependencies } = this.context
    const { review, implementation } = await this.unresolved(conversationId)
    const { conversation, run, item, project } = review
    const { target } = run.profile
    models.require(target)
    const implementationChangePrompt = await this.exclusively(
      [conversationId, implementation.id],
      run.id,
      async (signal) =>
        generateReviewChanges(
          {
            projectId: item.projectId,
            cwd: await dependencies.workItemDirectory(item.id),
            target,
            workItem: item,
            plan: approvedImplementationPlan(item),
            review: conversation,
            checks: getReviewChecks(item.timeline),
            standardsFiles:
              project.standardsFiles ?? (await discoverProjectStandards(project.repositoryLocation))
          },
          dependencies.connect,
          signal
        )
    )
    return { ok: true, conversation, implementationChangePrompt }
  }

  /**
   * Commits and verifies the changes made during Review. Completing it also merges them into the
   * source branch, which only applies to Projects without a GitHub remote.
   */
  async prepare(conversationId: string, complete: boolean): Promise<ConversationReply> {
    const { sessions, dependencies } = this.context
    const session = sessions.get(conversationId)
    if (!session || session.active || sessions.isChanging(conversationId))
      throw new UserFacingError('Wait for Review to finish.')
    const review = await this.finished(
      conversationId,
      'Finish the Review report before continuing.'
    )
    const cwd = await dependencies.workItemDirectory(review.item.id)
    if (complete && (await new GitHubWorkspace().remotes(cwd)).length)
      throw new UserFacingError(
        'This Project has a valid GitHub remote. Open the pull request details instead.'
      )
    await this.exclusively([conversationId], review.run.id, async (signal) => {
      const commit = await this.commitAndVerify(review, cwd, signal)
      const changes = await repositoryChanges(cwd, review.item.workspace!.baseCommit)
      if (complete)
        await mergeLocalReview(
          await dependencies.executionDirectory(review.item.projectId),
          review.item.workspace!.sourceBranch,
          commit
        )
      const acceptedAt = new Date().toISOString()
      const output = review.conversation.turns.at(-1)!.assistantText
      const entries: WorkItemTimelineEntryInput[] = [
        {
          type: 'review_prepared',
          agentRunId: review.run.id,
          description: 'Review changes committed and checks completed.',
          payload: { commit, output }
        }
      ]
      if (complete)
        entries.push({
          type: 'task_completed',
          description: 'Implementation accepted after Review.'
        })
      await this.context.store.change(review.item.id, (item) =>
        changeRun(appendToTimeline(item, ...entries), review.run.id, (run) => ({
          ...run,
          status: 'completed',
          finishedAt: acceptedAt,
          stageResult: { content: output, ...changes, acceptedAt }
        }))
      )
      await sessions.announce(session)
    })
    return sessions.reply(session)
  }

  private async finished(conversationId: string, unfinished: string): Promise<FinishedReview> {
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
      throw new UserFacingError(unfinished)
    const state = await store.state()
    const item = state.workItems.find(({ id }) => id === conversation.workItemId)!
    assertInReview(item, 'This Work Item is not in Review.')
    const project = state.projects.find(({ id }) => id === item.projectId)!
    return { session, conversation, run, item, project }
  }

  /** Holds the Run slot and the Conversations while an operation that can be cancelled runs. */
  private async exclusively<T>(
    conversationIds: [string, ...string[]],
    runId: string,
    operation: (signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const { sessions, runs } = this.context
    runs.claim(runId)
    const controller = new AbortController()
    this.controllers.set(conversationIds[0], controller)
    for (const id of conversationIds) sessions.beginChange(id)
    try {
      return await operation(controller.signal)
    } finally {
      for (const id of conversationIds) sessions.endChange(id)
      this.controllers.delete(conversationIds[0])
      runs.release(runId)
    }
  }

  private async checkAndReport(
    session: RuntimeConversation,
    run: ImplementationRun,
    signal: AbortSignal
  ): Promise<void> {
    const { sessions, store, runs, dependencies } = this.context
    const { workItemId, projectId } = session.projection()
    try {
      const { checks } = (await store.state()).projects.find(({ id }) => id === projectId)!
      const cwd = await dependencies.workItemDirectory(workItemId!)
      await this.runChecks(workItemId!, run.id, checks, cwd, signal)
      if (signal.aborted) throw new UserFacingError('Review interrupted during automated checks.')
      await this.record(workItemId!, {
        type: 'review_started',
        agentRunId: run.id,
        description: 'Review started.'
      })
      runs.startDeadline(session, workItemId!, run)
      await this.send(session, run)
    } catch (error) {
      await runs.abandon(workItemId!, run.id, userMessage(error, failureFallback))
      await sessions.announce(session)
    }
  }

  private async commitAndVerify(
    { item, project, run }: FinishedReview,
    cwd: string,
    signal: AbortSignal
  ): Promise<string> {
    const { models, dependencies } = this.context
    if ((await currentBranch(cwd)) !== item.workspace!.branch)
      throw new UserFacingError('Return to the Work Item branch before completing Review.')
    if (await hasUncommittedChanges(cwd))
      await commitWorkspace({
        cwd,
        project,
        target: models.commitMessages ?? run.profile.target,
        connect: dependencies.connect,
        subject: 'Review changes',
        retry: 'Retry Review completion.'
      })
    const tree = await snapshotTree(cwd)
    await this.runChecks(item.id, run.id, project.checks, cwd, signal)
    if (signal.aborted) throw new UserFacingError('Review verification interrupted.')
    if (tree !== (await snapshotTree(cwd)) || (await hasUncommittedChanges(cwd)))
      throw new UserFacingError(
        'Checks changed files. Inspect the changes and retry to commit and verify them.'
      )
    return headCommit(cwd)
  }

  private async send(
    session: RuntimeConversation,
    run: ImplementationRun,
    request?: SendRequest
  ): Promise<void> {
    const { store, models, dependencies } = this.context
    const conversation = session.projection()
    const state = await store.state()
    const item = state.workItems.find(({ id }) => id === conversation.workItemId)!
    const project = state.projects.find(({ id }) => id === conversation.projectId)!
    const cwd = await dependencies.workItemDirectory(item.id)
    if ((await currentBranch(cwd)) !== item.workspace?.branch)
      throw new UserFacingError('Return to the Work Item branch before reviewing.')
    const checks = getReviewChecks(item.timeline)
    const results = checks.flatMap(({ result }) => (result ? [result] : []))
    const directory = await mkdtemp(join(tmpdir(), 'cubit-review-'))
    const discard = (): Promise<void> => rm(directory, { recursive: true, force: true })
    try {
      const contextFile = join(directory, 'context.json')
      const evidence = {
        standards: await readStandards(project, cwd),
        checks: checks.map(({ check }) => check),
        results,
        priorReview: conversation.turns,
        conversations: state.conversations.filter(
          ({ workItemId, purpose }) => workItemId === item.id && purpose !== 'review'
        )
      }
      await writeFile(contextFile, JSON.stringify(evidence, null, 2))
      const prompt = request
        ? `${request.prompt}\n\nCurrent review evidence (including full prior conversations and check outputs): ${JSON.stringify(contextFile)}`
        : buildReviewPrompt({
            workItem: item,
            plan: approvedImplementationPlan(item),
            changedFiles: (await repositoryChanges(cwd, item.workspace.baseCommit)).changedFiles,
            results,
            contextFile
          })
      await session.send(
        prompt,
        cwd,
        dependencies.connect,
        undefined,
        {
          runId: run.id,
          profile: run.profile,
          ...(request ? {} : { promptOrigin: 'injected' as const })
        },
        {
          developerInstructions: reviewConversationInstructions,
          attachments: request?.attachments,
          attachmentPolicy: getAttachmentPolicy(models.find(run.profile.target)?.capabilities),
          saveAttachments: (turnId, attachments) =>
            dependencies.persistence.saveAttachments(session.id, turnId, attachments)
        }
      )
      void session
        .whenFinished()
        .finally(discard)
        .catch(() => undefined)
    } catch (error) {
      await discard()
      throw error
    }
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
    await store.change(workItemId, (item) => appendToTimeline(item, entry))
    await sessions.announceWhere((conversation) => conversation.workItemId === workItemId)
  }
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
