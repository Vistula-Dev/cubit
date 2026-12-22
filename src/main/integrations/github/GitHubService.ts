import { userMessage } from '../../UserFacingError.ts'
import {
  buildPullRequestDescription,
  type PullRequestSummaries,
  type PullRequestSummaryInput
} from './pullRequestDescription.ts'
import { z } from 'zod'
import {
  githubRequestSchema,
  type GitHubApproval,
  type GitHubBinding,
  type GitHubPullRequest,
  type GitHubReply,
  type GitHubRequest,
  type GitHubPreview
} from '../../../shared/integrations/github/contracts.ts'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import { getWorkItemLifecycle } from '../../../shared/workItemLifecycle.ts'
import type { Preferences } from '../../../shared/settings.ts'
import {
  createWorkItemTimelineEntry,
  workItemTimelineEntryCatalog,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItemTimeline.ts'
import { PersistenceService } from '../../persistence/PersistenceService.ts'
import { ProjectService } from '../../projects/ProjectService.ts'
import {
  GitHubClient,
  remoteRepositorySchema,
  remotePullRequestSchema,
  type RemotePullRequest
} from './GitHubClient.ts'
import { GitHubStore } from './GitHubStore.ts'
import type { GitHubDocument } from './GitHubStore.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { PersistedAppState } from '../../persistence/PersistenceService.ts'
import type { GitHubWorkspace } from '../../repository/GitHubWorkspace.ts'
import { GitHubError } from './GitHubError.ts'
import type { CodeDependencyEvidence } from '../../projects/codeDependencyReadiness.ts'

type ItemRequest = Extract<GitHubRequest, { workItemId: string }>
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
  pullRequestTarget: () => Preferences['github.pullRequestTarget']
  summarize: (input: PullRequestSummaryInput) => Promise<PullRequestSummaries>
}

const exclusiveActions: ReadonlySet<GitHubRequest['action']> = new Set([
  'bind',
  'unbind',
  'linkPullRequest',
  'publish',
  'createPullRequest'
])

export class GitHubService {
  private readonly publishing = new Set<string>()
  private changing = false
  private readonly summaryCache = new Map<
    string,
    { source: string; summaries: Promise<PullRequestSummaries> }
  >()
  constructor(
    private readonly store: GitHubStore,
    private readonly client: GitHubClient,
    private readonly projects: ProjectService,
    private readonly persistence: PersistenceService,
    private readonly options: GitHubServiceOptions
  ) {}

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
      const state = await this.persistence.load()
      if (!state.ok)
        throw new GitHubError('Project data is unavailable. Retry prerequisite verification.')
      const mergeCommits: Record<string, string> = {}
      for (const id of blockerWorkItemIds) {
        const blocker = state.value.workItems.find(
          (item) => item.id === id && item.projectId === projectId
        )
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
      throw new GitHubError(
        userMessage(error, 'Prerequisite delivery could not be verified. Refresh GitHub and retry.')
      )
    }
  }

  request<Request extends GitHubRequest>(input: Request): Promise<GitHubReply<Request['action']>>
  request(input: unknown): Promise<GitHubReply>
  async request(input: unknown): Promise<GitHubReply> {
    const parsed = githubRequestSchema.safeParse(input)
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
      if (exclusive) this.changing = false
    }
  }

  private async answer(request: GitHubRequest): Promise<GitHubReply> {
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
            remotes: await this.options.workspace.remotes(cwd)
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
          return { ok: true, preview: await this.preview(request) }
        case 'linkPullRequest':
          return await this.link(request)
        case 'publish':
        case 'createPullRequest':
          return await this.publish(request)
        case 'branchStatus':
        case 'publishBranch':
          return { ok: false, error: 'Unsupported GitHub operation.' }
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
    request: Extract<GitHubRequest, { action: 'repository' }>
  ): Promise<GitHubReply<'repository'>> {
    const cwd = await this.projects.executionDirectory(request.projectId)
    const remotes = await this.options.workspace.remotes(cwd)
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
    request: Extract<GitHubRequest, { action: 'bind' }>
  ): Promise<GitHubReply<'bind'>> {
    this.assertIdle()
    const account = await this.client.account()
    const remotes = await this.options.workspace.remotes(
      await this.projects.executionDirectory(request.projectId)
    )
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
    const state = await this.persistence.load()
    if (!state.ok) throw new GitHubError('Project data is unavailable.')
    const item = state.value.workItems.find(
      ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
    )
    if (!item) throw new GitHubError('Work Item was not found in this Project.')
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
    return { item, binding, linked, state: state.value }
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
    const result = await this.persistence.update((state) => {
      const item = state.workItems.find(
        (item) => item.id === request.workItemId && item.projectId === request.projectId
      )
      if (!item)
        return { ok: false, error: { code: 'invalid', message: 'Work Item was not found.' } }
      const next = entries(item)
      if (!next.length) return { ok: true, value: state }
      const workItems = state.workItems.map((current) =>
        current.id === item.id
          ? {
              ...current,
              timeline: [
                ...current.timeline,
                ...next.map((entry) => createWorkItemTimelineEntry(entry))
              ]
            }
          : current
      )
      return { ok: true, value: { ...state, workItems } }
    })
    if (!result.ok)
      throw new GitHubError('Could not save GitHub timeline events. Refresh and retry.')
  }

  private async sync(
    request: Extract<GitHubRequest, { action: 'syncWorkItem' }>
  ): Promise<GitHubReply<'syncWorkItem'>> {
    const connection = await this.store.read()
    if (!connection.projects[request.projectId]) {
      const state = await this.persistence.load()
      const item =
        state.ok &&
        state.value.workItems.find(
          ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
        )
      if (!item) throw new GitHubError('Work Item was not found in this Project.')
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
    request: Extract<GitHubRequest, { action: 'linkPullRequest' }>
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

  private async preview(
    request: ItemRequest,
    skipReview = 'skipReview' in request && request.skipReview === true
  ): Promise<GitHubPreview> {
    const { item, binding, state } = await this.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    if (
      this.options.runActive() ||
      state.conversations.some(
        (conversation) =>
          conversation.workItemId === item.id && isConversationTurnActive(conversation.turns.at(-1))
      )
    )
      throw new GitHubError(
        'Wait for active implementation and verification to finish before publishing.'
      )
    if (
      !['review', 'completed'].includes(
        getWorkItemLifecycle(item.timeline, item.implementationRuns)
      )
    )
      throw new GitHubError('Accept the implementation before publishing its changes.')
    const cwd = await this.projects.workItemExecutionDirectory(item.id)
    const inspected = await this.options.workspace.inspect(cwd, item.workspace.baseCommit)
    const accepted = item.timeline.findLast((entry) => entry.type === 'implementation_accepted')
    const review = item.timeline.findLast((entry) => entry.type === 'review_prepared')
    const reviewRun = item.reviewRuns.at(-1)
    const reviewConversation = state.conversations.find(
      ({ workItemId, purpose }) => workItemId === item.id && purpose === 'review'
    )
    const reviewRequired =
      item.assistanceMode &&
      (review?.type !== 'review_prepared' ||
        review.agentRunId !== reviewRun?.id ||
        reviewRun?.status !== 'completed' ||
        reviewConversation?.turns.at(-1)?.id !== reviewRun.turnId ||
        reviewRun.stageResult?.acceptedAt !== review.timestamp)
    if (
      accepted?.type !== 'implementation_accepted' ||
      (!reviewRequired && review?.type === 'review_prepared'
        ? review.payload.commit
        : accepted.payload?.commit) !== inspected.headCommit ||
      !inspected.clean ||
      inspected.branch !== item.workspace.branch
    )
      throw new GitHubError(
        'The branch has changed since acceptance. Accept the current implementation before publishing.'
      )
    const remotes = await this.options.workspace.remotes(cwd)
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
    if (reviewRequired && !skipReview)
      throw new GitHubError(
        'Prepare the completed Review before publishing. Open PR details from the Review conversation.',
        'failed',
        true
      )
    if (skipReview) {
      try {
        await this.client.api(
          `${this.path(binding)}/git/ref/heads/${encodeURIComponent(item.workspace.branch)}`,
          z.object({ object: z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/) }) })
        )
      } catch {
        throw new GitHubError('Publish the Work Item branch before opening a PR without review.')
      }
    }
    const implementation = state.conversations.find(
      ({ workItemId, purpose }) => workItemId === item.id && purpose === 'implementation'
    )
    const evidence = (conversation: typeof implementation, runId: string | undefined): string =>
      conversation?.turns
        .filter((turn) => turn.runId === runId)
        .flatMap(({ messages }) => messages.map(({ role, content }) => `${role}: ${content}`))
        .join('\n\n') ?? ''
    const input: PullRequestSummaryInput = {
      projectId: item.projectId,
      target: reviewRun?.profile.target ?? item.implementationRuns.at(-1)?.profile.target ?? null,
      workItemName: item.name,
      workItemDescription: item.description,
      implementation:
        evidence(implementation, accepted.agentRunId) || accepted.payload?.output || '',
      review:
        evidence(reviewConversation, reviewRun?.id) ||
        (review?.type === 'review_prepared' ? review.payload.output : '')
    }
    const metadataOnly = 'metadataOnly' in request && request.metadataOnly === true
    const summaries = metadataOnly ? null : await this.pullRequestSummaries(item.id, input)
    return {
      approval: {
        headCommit: inspected.headCommit,
        branch: inspected.branch,
        binding,
        ...(skipReview ? { skipReview: true as const } : {})
      },
      title: item.name,
      body: summaries
        ? buildPullRequestDescription(
            item,
            skipReview
              ? {
                  ...summaries,
                  review: `Opened without a successful review by explicit user confirmation.\n\n${summaries.review}`
                }
              : summaries,
            reviewRun?.id ?? accepted.agentRunId
          )
        : '',
      commits: inspected.commits,
      defaultTargetBranch:
        this.options.pullRequestTarget() === 'work-item-source'
          ? (item.workspace.sourceBranch ?? binding.baseBranch)
          : binding.baseBranch
    }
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
    const current = (await this.preview(request, approval.skipReview === true)).approval
    if (JSON.stringify(current) !== JSON.stringify(approval))
      throw new GitHubError('Publication details changed. Open a new preview before publishing.')
  }

  private async publish(
    request: Extract<GitHubRequest, { action: 'publish' | 'createPullRequest' }>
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
      if (request.action === 'publish') {
        await this.options.workspace.push(
          await this.projects.workItemExecutionDirectory(request.workItemId),
          request.approval
        )
        await this.record(request, (item) =>
          item.timeline.some(
            (entry) =>
              entry.type === 'changes_pushed_to_github' &&
              entry.payload.repositoryId === binding.repositoryId &&
              entry.payload.branch === request.approval.branch &&
              entry.payload.commit === request.approval.headCommit
          )
            ? []
            : [
                {
                  type: 'changes_pushed_to_github',
                  description: 'Changes pushed to GitHub.',
                  payload: {
                    repositoryId: binding.repositoryId,
                    branch: request.approval.branch,
                    commit: request.approval.headCommit
                  }
                }
              ]
        )
        return { ok: true }
      }
      const existing = await this.find(binding, request.approval.branch)
      if (existing)
        return {
          ok: true,
          pullRequest: await this.save(request, binding, existing)
        }
      const remote = await this.client.api(
        `${this.path(binding)}/git/ref/heads/${encodeURIComponent(request.approval.branch)}`,
        z.object({ object: z.object({ sha: z.string() }) })
      )
      if (remote.object.sha !== request.approval.headCommit)
        throw new GitHubError('Publish the accepted commits before creating the pull request.')
      if (request.baseBranch === request.approval.branch)
        throw new GitHubError('Choose a target branch different from the Work Item branch.')
      await this.client.api(
        `${this.path(binding)}/branches/${encodeURIComponent(request.baseBranch)}`,
        z.object({ name: z.string() })
      )
      let pr: RemotePullRequest
      try {
        pr = await this.client.api(`${this.path(binding)}/pulls`, remotePullRequestSchema, {
          title: request.title,
          body: request.body,
          head: request.approval.branch,
          base: request.baseBranch,
          draft: request.draft
        })
      } catch (error) {
        // A timed-out creation may have succeeded on GitHub; reconcile before allowing a retry.
        const recovered = await this.find(binding, request.approval.branch).catch(() => null)
        if (!recovered) throw error
        pr = recovered
      }
      return { ok: true, pullRequest: await this.save(request, binding, pr) }
    } finally {
      this.publishing.delete(request.workItemId)
    }
  }
}
