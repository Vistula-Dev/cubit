import { userMessage } from '../../UserFacingError.ts'
import {
  buildPullRequestDescription,
  type PullRequestSummaries,
  type PullRequestSummaryInput
} from './pullRequestDescription.ts'
import { z } from 'zod'
import {
  githubPullRequestRequestSchema,
  type GitHubApproval,
  type GitHubBinding,
  type GitHubPullRequest,
  type GitHubReply,
  type GitHubPullRequestRequest,
  type GitHubPreview
} from '../../../shared/integrations/github/contracts.ts'
import type { ImplementationRun } from '../../../shared/implementationRuns.ts'
import { isConversationTurnActive, type ConversationRecord } from '../../../shared/conversations.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import type { Preferences } from '../../../shared/settings.ts'
import {
  createWorkItemTimelineEntry,
  latestTimelineEntry,
  workItemTimelineEntryCatalog,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItemTimeline.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import {
  GitHubClient,
  remoteRepositorySchema,
  remotePullRequestSchema,
  type RemotePullRequest
} from './GitHubClient.ts'
import { GitHubStore } from './GitHubStore.ts'
import type { GitHubDocument } from './GitHubStore.ts'
import type { WorkItemData, WorkItemWorkspace } from '../../../shared/projects.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { gitHubRemotes } from '../../repository/git.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import { GitHubError } from './GitHubError.ts'
import type { CodeDependencyEvidence } from '../../workItems/codeDependencyReadiness.ts'

type ItemRequest = Extract<GitHubPullRequestRequest, { workItemId: string }>
type TimelineEntry<Type extends WorkItemTimelineEntry['type']> = Extract<
  WorkItemTimelineEntry,
  { type: Type }
>
type PullRequestTimelineEntry = Extract<
  WorkItemTimelineEntry,
  { payload: { repositoryId: number; number: number } }
>

interface WorkItemContext {
  item: WorkItemData
  binding: GitHubBinding
  linked: GitHubDocument['workItems'][string] | undefined
  state: PersistedAppState
}

interface GitHubServiceOptions {
  workspace: GitHubWorkspace
  runActive: () => boolean
  /** Called after every action that may have changed what the interface shows. */
  changed?: () => void
  pullRequestTarget: () => Preferences['github.pullRequestTarget']
  summarize: (input: PullRequestSummaryInput) => Promise<PullRequestSummaries>
}

const exclusiveActions: ReadonlySet<GitHubPullRequestRequest['action']> = new Set([
  'bind',
  'unbind',
  'linkPullRequest',
  'publish',
  'createPullRequest'
])

/** The latest Review of a Work Item and whether publication has to wait for it. */
interface ReviewEvidence {
  run: ImplementationRun | undefined
  prepared: TimelineEntry<'review_prepared'> | undefined
  conversation: ConversationRecord | undefined
  required: boolean
}

/** A Work Item whose accepted implementation is what its branch contains. */
interface PublishableWork {
  item: WorkItemData
  workspace: WorkItemWorkspace
  binding: GitHubBinding
  accepted: TimelineEntry<'implementation_accepted'>
  review: ReviewEvidence
  implementation: ConversationRecord | undefined
  branch: Awaited<ReturnType<GitHubWorkspace['inspect']>>
}

function projectWorkItem(state: PersistedAppState, request: ItemRequest): WorkItemData {
  const item = state.workItems.find(
    ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
  )
  if (!item) throw new GitHubError('Work Item was not found in this Project.')
  return item
}

function reviewEvidence(item: WorkItemData, conversations: ConversationRecord[]): ReviewEvidence {
  const run = item.reviewRuns.at(-1)
  const prepared = latestTimelineEntry(item.timeline, 'review_prepared')
  const conversation = conversations.find(
    ({ workItemId, purpose }) => workItemId === item.id && purpose === 'review'
  )
  const current =
    prepared !== undefined &&
    run?.status === 'completed' &&
    prepared.agentRunId === run.id &&
    run.stageResult?.acceptedAt === prepared.timestamp &&
    conversation?.turns.at(-1)?.id === run.turnId
  return { run, prepared, conversation, required: item.assistanceMode && !current }
}

function transcript(
  conversation: ConversationRecord | undefined,
  runId: string | undefined
): string {
  return (conversation?.turns ?? [])
    .filter((turn) => turn.runId === runId)
    .flatMap(({ messages }) => messages.map(({ role, content }) => `${role}: ${content}`))
    .join('\n\n')
}

function summaryInput(work: PublishableWork): PullRequestSummaryInput {
  const { item, accepted, review, implementation } = work
  return {
    projectId: item.projectId,
    target: review.run?.profile.target ?? item.implementationRuns.at(-1)?.profile.target ?? null,
    workItemName: item.name,
    workItemDescription: item.description,
    implementation:
      transcript(implementation, accepted.agentRunId) || accepted.payload?.output || '',
    review: transcript(review.conversation, review.run?.id) || review.prepared?.payload.output || ''
  }
}

export class GitHubService {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly projects: ProjectService
  private readonly options: GitHubServiceOptions
  private readonly publishing = new Set<string>()
  private readonly saved: SavedState
  private changing = false
  private readonly summaryCache = new Map<
    string,
    { source: string; summaries: Promise<PullRequestSummaries> }
  >()
  constructor(
    store: GitHubStore,
    client: GitHubClient,
    projects: ProjectService,
    persistence: PersistenceService,
    options: GitHubServiceOptions
  ) {
    this.store = store
    this.client = client
    this.projects = projects
    this.options = options
    this.saved = new SavedState(persistence)
  }

  async codeDependencyEvidence(
    projectId: string,
    blockerWorkItemIds: string[]
  ): Promise<CodeDependencyEvidence> {
    try {
      const stored = await this.store.read()
      const binding = stored.projects[projectId]
      if (!binding) throw new GitHubError('Connect this Project to GitHub in Project settings.')
      if ((await this.client.account()).id !== binding.accountId)
        throw new GitHubError('Reconnect this Project to the active GitHub account.')
      const repository = await this.client.api(this.path(binding), remoteRepositorySchema)
      if (repository.id !== binding.repositoryId)
        throw new GitHubError('The GitHub repository changed. Reconnect the Project.')
      const targetPath = `${this.path(binding)}/git/ref/heads/${encodeURIComponent(binding.baseBranch)}`
      const targetSchema = z.object({
        object: z.object({ sha: z.string().regex(/^[a-f0-9]{40,64}$/i) })
      })
      const target = await this.client.api(targetPath, targetSchema)
      const { workItems } = await this.saved.state()
      const mergeCommits: Record<string, string> = {}
      for (const id of blockerWorkItemIds) {
        const blocker = workItems.find((item) => item.id === id && item.projectId === projectId)
        const linked = stored.workItems[id]
        if (
          !blocker?.workspace ||
          !linked ||
          linked.projectId !== projectId ||
          linked.repositoryId !== binding.repositoryId
        )
          throw new GitHubError(
            'A prerequisite has no linked delivery in this GitHub repository. Deliver and link its pull request, then retry.'
          )
        const pr = await this.client.api(
          `${this.path(binding)}/pulls/${linked.number}`,
          remotePullRequestSchema.extend({ merge_commit_sha: z.string().nullable() })
        )
        this.assertPullRequest(pr, binding, blocker.workspace.branch)
        if (!pr.merged_at || pr.base.ref !== binding.baseBranch || !pr.merge_commit_sha)
          throw new GitHubError(
            'A prerequisite must be merged into the configured GitHub target branch before implementation. Refresh and retry after delivery.'
          )
        mergeCommits[id] = pr.merge_commit_sha
      }
      const refreshed = await this.client.api(targetPath, targetSchema)
      if (
        refreshed.object.sha !== target.object.sha ||
        (await this.client.account()).id !== binding.accountId ||
        JSON.stringify((await this.store.read()).projects[projectId]) !== JSON.stringify(binding)
      )
        throw new GitHubError(
          'GitHub prerequisite evidence changed during verification. Refresh and retry.'
        )
      return { targetCommit: target.object.sha, mergeCommits }
    } catch (error) {
      if (error instanceof GitHubError) throw error
      throw new GitHubError(
        userMessage(
          error,
          'Prerequisite delivery could not be verified. Refresh GitHub and retry.'
        ),
        'failed',
        { cause: error }
      )
    }
  }

  request<Request extends GitHubPullRequestRequest>(
    input: Request
  ): Promise<GitHubReply<Request['action']>>
  request(input: unknown): Promise<GitHubReply>
  async request(input: unknown): Promise<GitHubReply> {
    const parsed = githubPullRequestRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid GitHub integration request.' }
    const request = parsed.data
    // Actions the user starts run one at a time; polling, including its sync, never waits for them.
    const exclusive = exclusiveActions.has(request.action)
    if (exclusive && this.changing)
      return {
        ok: false,
        error: 'Another GitHub action is running. Wait for it to finish and retry.'
      }
    if (exclusive) this.changing = true
    try {
      return await this.answer(request)
    } finally {
      if (exclusive) {
        this.changing = false
        this.options.changed?.()
      }
    }
  }

  private async answer(request: GitHubPullRequestRequest): Promise<GitHubReply> {
    try {
      switch (request.action) {
        case 'account':
          return { ok: true, ...(await this.client.status()) }
        case 'project': {
          const state = await this.store.read()
          const cwd = await this.projects.executionDirectory(request.projectId)
          return {
            ok: true,
            binding: state.projects[request.projectId] ?? null,
            remotes: await gitHubRemotes(cwd)
          }
        }
        case 'bind':
          return await this.bind(request)
        case 'repository':
          return await this.repository(request)
        case 'unbind':
          this.assertIdle()
          await this.projects.executionDirectory(request.projectId)
          await this.store.update((state) => {
            const projects = { ...state.projects }
            delete projects[request.projectId]
            return { ...state, projects }
          })
          return { ok: true }
        case 'syncWorkItem':
          return await this.sync(request)
        case 'pullRequests':
          return await this.pullRequests(request)
        case 'preview':
          return { ok: true, preview: await this.preview(request, request) }
        case 'linkPullRequest':
          return await this.link(request)
        case 'publish':
        case 'createPullRequest':
          return await this.publish(request)
      }
    } catch (error) {
      if (request.action === 'syncWorkItem') {
        const stored = await this.store.read().catch(() => null)
        const linked = stored?.workItems[request.workItemId]
        const binding = stored?.projects[request.projectId]
        if (
          linked?.projectId === request.projectId &&
          linked.repositoryId === binding?.repositoryId &&
          binding?.accountId === (await this.client.account().catch(() => null))?.id
        )
          return {
            ok: false,
            error: userMessage(error, 'GitHub synchronization failed.'),
            pullRequest: linked.cached
          }
      }
      return {
        ok: false,
        ...(error instanceof GitHubError && error.reviewRequired ? { reviewRequired: true } : {}),
        error: userMessage(error, 'GitHub integration operation failed. Refresh and retry.')
      }
    }
  }

  private assertIdle(): void {
    if (this.publishing.size)
      throw new GitHubError('Wait for GitHub publication to finish before changing the connection.')
  }

  private async repository(
    request: Extract<GitHubPullRequestRequest, { action: 'repository' }>
  ): Promise<GitHubReply<'repository'>> {
    const cwd = await this.projects.executionDirectory(request.projectId)
    const remotes = await gitHubRemotes(cwd)
    const remote = remotes.find(({ name }) => name === request.remote)
    if (!remote)
      throw new GitHubError('Choose a detected GitHub repository, then refresh its branches.')
    const account = await this.client.account()
    const repository = await this.client.api(
      `/repos/${remote.owner}/${remote.repository}`,
      remoteRepositorySchema
    )
    if (repository.permissions?.push === false)
      throw new GitHubError(
        'Your GitHub account cannot push to this repository. Choose another repository or ask its owner for access.'
      )
    const branches = await this.client.branches(remote.owner, remote.repository)
    if ((await this.client.account()).id !== account.id)
      throw new GitHubError(
        'GitHub account changed while loading branches. Refresh and choose the repository again.'
      )
    return { ok: true, defaultBranch: repository.default_branch, branches }
  }

  private async bind(
    request: Extract<GitHubPullRequestRequest, { action: 'bind' }>
  ): Promise<GitHubReply<'bind'>> {
    this.assertIdle()
    const account = await this.client.account()
    const remotes = await gitHubRemotes(await this.projects.executionDirectory(request.projectId))
    const remote = remotes.find(({ name }) => name === request.remote)
    if (!remote) throw new GitHubError('Choose a GitHub push remote from this Project repository.')
    const repository = await this.client.api(
      `/repos/${remote.owner}/${remote.repository}`,
      remoteRepositorySchema
    )
    await this.client.api(
      `/repos/${remote.owner}/${remote.repository}/branches/${encodeURIComponent(request.baseBranch)}`,
      z.object({ name: z.string() })
    )
    const binding: GitHubBinding = {
      accountId: account.id,
      repositoryId: repository.id,
      owner: repository.owner.login,
      repository: repository.name,
      remote: request.remote,
      baseBranch: request.baseBranch
    }
    if ((await this.client.account()).id !== account.id)
      throw new GitHubError('GitHub CLI account changed. Connect the repository again.')
    await this.store.update((state) => ({
      ...state,
      projects: { ...state.projects, [request.projectId]: binding }
    }))
    return { ok: true, binding }
  }

  private async context(request: ItemRequest): Promise<WorkItemContext> {
    const state = await this.saved.state()
    const item = projectWorkItem(state, request)
    const stored = await this.store.read()
    const binding = stored.projects[request.projectId]
    if (!binding) throw new GitHubError('Connect this Project to GitHub in Project settings.')
    if (binding.accountId !== (await this.client.account()).id)
      throw new GitHubError(
        'This Project belongs to another GitHub account. Reconnect its repository in Project settings.'
      )
    const record = stored.workItems[item.id]
    const linked =
      record?.projectId === item.projectId && record.repositoryId === binding.repositoryId
        ? record
        : undefined
    return { item, binding, linked, state }
  }

  private path(binding: GitHubBinding): string {
    return `/repos/${binding.owner}/${binding.repository}`
  }

  private async pullRequests(request: ItemRequest): Promise<GitHubReply<'pullRequests'>> {
    const { item, binding } = await this.context(request)
    const pullRequests = await this.client.paginate(
      `${this.path(binding)}/pulls?state=all&sort=updated&direction=desc&per_page=100`,
      remotePullRequestSchema
    )
    if ((await this.client.account()).id !== binding.accountId)
      throw new GitHubError('GitHub account changed. Refresh before searching pull requests again.')
    return {
      ok: true,
      pullRequests: pullRequests.map((pr) => ({
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        state: pr.merged_at ? 'merged' : pr.state,
        draft: pr.draft,
        headBranch: pr.head.ref,
        baseBranch: pr.base.ref,
        linkable: Boolean(
          item.workspace &&
          pr.head.ref === item.workspace.branch &&
          pr.head.repo?.id === binding.repositoryId &&
          pr.base.repo.id === binding.repositoryId
        )
      }))
    }
  }

  private async find(binding: GitHubBinding, branch: string): Promise<RemotePullRequest | null> {
    const query = new URLSearchParams({
      state: 'all',
      head: `${binding.owner}:${branch}`,
      per_page: '100',
      sort: 'created',
      direction: 'desc'
    })
    const prs = await this.client.api(
      `${this.path(binding)}/pulls?${query}`,
      z.array(remotePullRequestSchema)
    )
    return (
      prs.find(
        (pr) =>
          pr.head.ref === branch &&
          pr.head.repo?.id === binding.repositoryId &&
          pr.base.repo.id === binding.repositoryId
      ) ?? null
    )
  }

  private async save(
    request: ItemRequest,
    binding: GitHubBinding,
    pr: RemotePullRequest
  ): Promise<GitHubPullRequest> {
    const cached: GitHubPullRequest = {
      number: pr.number,
      title: pr.title,
      body: pr.body ?? '',
      url: pr.html_url,
      state: pr.merged_at ? 'merged' : pr.state,
      draft: pr.draft,
      headBranch: pr.head.ref,
      baseBranch: pr.base.ref,
      headCommit: pr.head.sha,
      syncedAt: new Date().toISOString()
    }
    await this.record(request, (item) => {
      const previous = item.timeline.findLast(
        (entry): entry is PullRequestTimelineEntry =>
          'payload' in entry &&
          typeof entry.payload === 'object' &&
          entry.payload !== null &&
          'repositoryId' in entry.payload &&
          entry.payload.repositoryId === binding.repositoryId &&
          'number' in entry.payload &&
          entry.payload.number === cached.number
      )
      const payload = {
        repositoryId: binding.repositoryId,
        number: cached.number,
        state: cached.state,
        draft: cached.draft
      }
      const entries: WorkItemTimelineEntryInput[] = []
      const add = (type: PullRequestTimelineEntry['type']): void => {
        entries.push({
          type,
          description: `${workItemTimelineEntryCatalog[type].label} (#${cached.number}).`,
          payload
        })
      }
      if (!previous) add('pull_request_created')
      const last = previous?.payload
      if (
        last &&
        last.state === cached.state &&
        (cached.state !== 'open' || last.draft === cached.draft)
      )
        return []
      if (cached.state === 'merged') {
        add('pull_request_merged')
        entries.push({
          type: 'task_completed',
          description: 'Task completed after pull request merge.'
        })
      } else if (cached.state === 'closed') add('pull_request_closed')
      else if (previous)
        add(cached.draft ? 'pull_request_moved_to_draft' : 'pull_request_ready_for_review')
      return entries
    })
    await this.store.update((state) => ({
      ...state,
      workItems: {
        ...state.workItems,
        [request.workItemId]: {
          projectId: request.projectId,
          repositoryId: binding.repositoryId,
          number: pr.number,
          cached
        }
      }
    }))
    return cached
  }

  private async record(
    request: ItemRequest,
    entries: (item: WorkItemData) => WorkItemTimelineEntryInput[]
  ): Promise<void> {
    await this.saved.update((state) => {
      const item = projectWorkItem(state, request)
      const added = entries(item).map((entry) => createWorkItemTimelineEntry(entry))
      if (!added.length) return state
      return {
        ...state,
        workItems: state.workItems.map((current) =>
          current.id === item.id
            ? { ...current, timeline: [...current.timeline, ...added] }
            : current
        )
      }
    })
  }

  private async sync(
    request: Extract<GitHubPullRequestRequest, { action: 'syncWorkItem' }>
  ): Promise<GitHubReply<'syncWorkItem'>> {
    const connection = await this.store.read()
    if (!connection.projects[request.projectId]) {
      const item = projectWorkItem(await this.saved.state(), request)
      return {
        ok: true,
        connected: false,
        branch: item.workspace?.branch ?? null,
        pullRequest: null,
        message:
          'Set up pull requests below, or in Project settings, to choose this Project’s repository and target branch.'
      }
    }
    const { item, binding, linked } = await this.context(request)
    if (!item.workspace) return { ok: true, connected: true, branch: null, pullRequest: null }
    try {
      const pr = linked
        ? await this.client.api(
            `${this.path(binding)}/pulls/${linked.number}`,
            remotePullRequestSchema
          )
        : await this.find(binding, item.workspace.branch)
      if (!pr)
        return { ok: true, connected: true, branch: item.workspace.branch, pullRequest: null }
      this.assertPullRequest(pr, binding, item.workspace.branch)
      return {
        ok: true,
        connected: true,
        branch: item.workspace.branch,
        pullRequest: await this.save(request, binding, pr)
      }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Could not synchronize pull request.'),
        pullRequest: linked?.cached ?? null
      }
    }
  }

  private assertPullRequest(pr: RemotePullRequest, binding: GitHubBinding, branch: string): void {
    if (
      pr.head.repo?.id !== binding.repositoryId ||
      pr.base.repo.id !== binding.repositoryId ||
      pr.head.ref !== branch
    )
      throw new GitHubError(
        'The pull request does not belong to this Work Item’s repository and branch.'
      )
  }

  private async link(
    request: Extract<GitHubPullRequestRequest, { action: 'linkPullRequest' }>
  ): Promise<GitHubReply<'linkPullRequest'>> {
    const { item, binding } = await this.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    const pr = await this.client.api(
      `${this.path(binding)}/pulls/${request.number}`,
      remotePullRequestSchema
    )
    this.assertPullRequest(pr, binding, item.workspace.branch)
    return { ok: true, pullRequest: await this.save(request, binding, pr) }
  }

  /** Refuses to publish anything but the clean, accepted and reviewed state of a branch. */
  private async assertPublishable(
    request: ItemRequest,
    skipReview: boolean
  ): Promise<PublishableWork> {
    const { item, binding, state } = await this.context(request)
    const { workspace } = item
    if (!workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    const conversations = state.conversations.filter(({ workItemId }) => workItemId === item.id)
    if (
      this.options.runActive() ||
      conversations.some(({ turns }) => isConversationTurnActive(turns.at(-1)))
    )
      throw new GitHubError(
        'Wait for active implementation and verification to finish before publishing.'
      )
    const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
    const accepted = latestTimelineEntry(item.timeline, 'implementation_accepted')
    if (!accepted || !['review', 'completed'].includes(stage))
      throw new GitHubError('Accept the implementation before publishing its changes.')
    const cwd = await this.projects.workspaces.directory(item.id)
    const branch = await this.options.workspace.inspect(cwd, workspace.baseCommit)
    const review = reviewEvidence(item, conversations)
    const approved = (!review.required && review.prepared) || accepted
    if (
      approved.payload?.commit !== branch.headCommit ||
      !branch.clean ||
      branch.branch !== workspace.branch
    )
      throw new GitHubError(
        'The branch has changed since acceptance. Accept the current implementation before publishing.'
      )
    await this.assertRemote(cwd, binding)
    if (review.required && !skipReview)
      throw new GitHubError(
        'Prepare the completed Review before publishing. Open PR details from the Review conversation.',
        'failed',
        { reviewRequired: true }
      )
    if (skipReview) await this.assertBranchPublished(binding, workspace.branch)
    const implementation = conversations.find(({ purpose }) => purpose === 'implementation')
    return { item, workspace, binding, accepted, review, implementation, branch }
  }

  private async assertRemote(cwd: string, binding: GitHubBinding): Promise<void> {
    const remotes = await gitHubRemotes(cwd)
    if (
      !remotes.some(
        (remote) =>
          remote.name === binding.remote &&
          remote.owner.toLowerCase() === binding.owner.toLowerCase() &&
          remote.repository.toLowerCase() === binding.repository.toLowerCase()
      )
    )
      throw new GitHubError(
        'The GitHub push remote changed. Reconnect this Project repository before publishing.'
      )
  }

  private async assertBranchPublished(binding: GitHubBinding, branch: string): Promise<void> {
    try {
      await this.client.api(
        `${this.path(binding)}/git/ref/heads/${encodeURIComponent(branch)}`,
        z.object({ object: z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/) }) })
      )
    } catch (cause) {
      throw new GitHubError(
        'Publish the Work Item branch before opening a PR without review.',
        'failed',
        { cause }
      )
    }
  }

  private async preview(
    request: ItemRequest,
    { skipReview = false, metadataOnly = false }: { skipReview?: boolean; metadataOnly?: boolean }
  ): Promise<GitHubPreview> {
    const work = await this.assertPublishable(request, skipReview)
    const { item, workspace, binding, branch } = work
    return {
      approval: {
        headCommit: branch.headCommit,
        branch: branch.branch,
        binding,
        ...(skipReview ? { skipReview } : {})
      },
      title: item.name,
      body: metadataOnly ? '' : await this.description(work, skipReview),
      commits: branch.commits,
      defaultTargetBranch:
        this.options.pullRequestTarget() === 'work-item-source'
          ? (workspace.sourceBranch ?? binding.baseBranch)
          : binding.baseBranch
    }
  }

  private async description(work: PublishableWork, skipReview: boolean): Promise<string> {
    const { item, review, accepted } = work
    const summaries = await this.pullRequestSummaries(item.id, summaryInput(work))
    return buildPullRequestDescription(
      item,
      skipReview
        ? {
            ...summaries,
            review: `Opened without a successful review by explicit user confirmation.\n\n${summaries.review}`
          }
        : summaries,
      review.run?.id ?? accepted.agentRunId
    )
  }

  private async pullRequestSummaries(
    workItemId: string,
    input: PullRequestSummaryInput
  ): Promise<PullRequestSummaries> {
    const source = JSON.stringify(input)
    const current = this.summaryCache.get(workItemId)
    if (current?.source === source) return current.summaries
    const summaries = this.options.summarize(input)
    const entry = { source, summaries }
    this.summaryCache.set(workItemId, entry)
    try {
      return await summaries
    } catch (error) {
      if (this.summaryCache.get(workItemId) === entry) this.summaryCache.delete(workItemId)
      throw error
    }
  }

  private async validateApproval(request: ItemRequest, approval: GitHubApproval): Promise<void> {
    // The approval does not contain the description, so none is generated for the comparison.
    const { approval: current } = await this.preview(request, {
      skipReview: approval.skipReview,
      metadataOnly: true
    })
    if (JSON.stringify(current) !== JSON.stringify(approval))
      throw new GitHubError('Publication details changed. Open a new preview before publishing.')
  }

  private async publish(
    request: Extract<GitHubPullRequestRequest, { action: 'publish' | 'createPullRequest' }>
  ): Promise<GitHubReply> {
    if (this.publishing.has(request.workItemId))
      throw new GitHubError('Publication is already running for this Work Item.')
    this.publishing.add(request.workItemId)
    try {
      await this.validateApproval(request, request.approval)
      const { binding } = await this.context(request)
      const repository = await this.client.api(this.path(binding), remoteRepositorySchema)
      if (repository.id !== binding.repositoryId)
        throw new GitHubError(
          'Repository identity changed. Reconnect the Project before publishing.'
        )
      return request.action === 'publish'
        ? await this.pushBranch(request, binding)
        : { ok: true, pullRequest: await this.createPullRequest(request, binding) }
    } finally {
      this.publishing.delete(request.workItemId)
    }
  }

  private async pushBranch(
    request: Extract<GitHubPullRequestRequest, { action: 'publish' }>,
    binding: GitHubBinding
  ): Promise<GitHubReply<'publish'>> {
    const { branch, headCommit } = request.approval
    await this.options.workspace.push(
      await this.projects.workspaces.directory(request.workItemId),
      request.approval
    )
    const payload = { repositoryId: binding.repositoryId, branch, commit: headCommit }
    await this.record(request, (item) =>
      item.timeline.some(
        (entry) =>
          entry.type === 'changes_pushed_to_github' &&
          entry.payload.repositoryId === payload.repositoryId &&
          entry.payload.branch === branch &&
          entry.payload.commit === headCommit
      )
        ? []
        : [
            {
              type: 'changes_pushed_to_github',
              description: 'Changes pushed to GitHub.',
              payload
            }
          ]
    )
    return { ok: true }
  }

  private async createPullRequest(
    request: Extract<GitHubPullRequestRequest, { action: 'createPullRequest' }>,
    binding: GitHubBinding
  ): Promise<GitHubPullRequest> {
    const { branch, headCommit } = request.approval
    const existing = await this.find(binding, branch)
    if (existing) return this.save(request, binding, existing)
    const remote = await this.client.api(
      `${this.path(binding)}/git/ref/heads/${encodeURIComponent(branch)}`,
      z.object({ object: z.object({ sha: z.string() }) })
    )
    if (remote.object.sha !== headCommit)
      throw new GitHubError('Publish the accepted commits before creating the pull request.')
    if (request.baseBranch === branch)
      throw new GitHubError('Choose a target branch different from the Work Item branch.')
    await this.client.api(
      `${this.path(binding)}/branches/${encodeURIComponent(request.baseBranch)}`,
      z.object({ name: z.string() })
    )
    const created = await this.client
      .api(`${this.path(binding)}/pulls`, remotePullRequestSchema, {
        title: request.title,
        body: request.body,
        head: branch,
        base: request.baseBranch,
        draft: request.draft
      })
      .catch(async (error: unknown) => {
        // A timed-out creation may have succeeded on GitHub; reconcile before allowing a retry.
        const recovered = await this.find(binding, branch).catch(() => null)
        if (!recovered) throw error
        return recovered
      })
    return this.save(request, binding, created)
  }
}
