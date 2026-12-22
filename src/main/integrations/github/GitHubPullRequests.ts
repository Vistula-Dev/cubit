import { z } from 'zod'
import { isConversationTurnActive } from '../../../shared/conversations.ts'
import type {
  GitHubApproval,
  GitHubBinding,
  GitHubPreview,
  GitHubPullRequest,
  GitHubPullRequestRequest,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { Preferences } from '../../../shared/settings.ts'
import { getWorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  latestTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItems/workItemTimeline.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { gitHubRemotes } from '../../repository/git.ts'
import { userMessage } from '../../UserFacingError.ts'
import {
  assertPullRequest,
  remotePullRequestSchema,
  repositoryPath,
  type GitHubClient,
  type RemotePullRequest
} from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubDocument, GitHubStore } from './GitHubStore.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import { reviewEvidence, summaryInput, type PublishableWork } from './publishableWork.ts'
import {
  buildPullRequestDescription,
  type PullRequestSummaries,
  type PullRequestSummaryInput
} from './pullRequestDescription.ts'
import { pullRequestTimelineEntries } from './pullRequestTimeline.ts'

type ItemRequest = Extract<GitHubPullRequestRequest, { workItemId: string }>

interface WorkItemContext {
  item: WorkItemData
  binding: GitHubBinding
  linked: GitHubDocument['workItems'][string] | undefined
  state: PersistedAppState
}

export interface PullRequestOptions {
  workspace: GitHubWorkspace
  runActive: () => boolean
  pullRequestTarget: () => Preferences['github.pullRequestTarget']
  summarize: (input: PullRequestSummaryInput) => Promise<PullRequestSummaries>
}

function projectWorkItem(state: PersistedAppState, request: ItemRequest): WorkItemData {
  const item = state.workItems.find(
    ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
  )
  if (!item) throw new GitHubError('Work Item was not found in this Project.')
  return item
}

/** Publishes the accepted work of Work Items and follows their pull requests. */
export class GitHubPullRequests {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly projects: ProjectService
  private readonly options: PullRequestOptions
  private readonly saved: SavedState
  private readonly summaryCache = new Map<
    string,
    { source: string; summaries: Promise<PullRequestSummaries> }
  >()

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    projects: ProjectService,
    persistence: PersistenceService,
    options: PullRequestOptions
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.projects = projects
    this.options = options
    this.saved = new SavedState(persistence)
  }

  async list(request: ItemRequest): Promise<GitHubReply<'pullRequests'>> {
    const { item, binding } = await this.context(request)
    const pullRequests = await this.client.paginate(
      `${repositoryPath(binding)}/pulls?state=all&sort=updated&direction=desc&per_page=100`,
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

  async link(
    request: Extract<GitHubPullRequestRequest, { action: 'linkPullRequest' }>
  ): Promise<GitHubReply<'linkPullRequest'>> {
    const { item, binding } = await this.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    const pr = await this.client.api(
      `${repositoryPath(binding)}/pulls/${request.number}`,
      remotePullRequestSchema
    )
    assertPullRequest(pr, binding, item.workspace.branch)
    return { ok: true, pullRequest: await this.save(request, binding, pr) }
  }

  async sync(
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
    let linked: WorkItemContext['linked']
    try {
      const context = await this.context(request)
      const { item, binding } = context
      linked = context.linked
      if (!item.workspace) return { ok: true, connected: true, branch: null, pullRequest: null }
      const pr = linked
        ? await this.client.api(
            `${repositoryPath(binding)}/pulls/${linked.number}`,
            remotePullRequestSchema
          )
        : await this.find(binding, item.workspace.branch)
      if (!pr)
        return { ok: true, connected: true, branch: item.workspace.branch, pullRequest: null }
      assertPullRequest(pr, binding, item.workspace.branch)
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
        `${repositoryPath(binding)}/git/ref/heads/${encodeURIComponent(branch)}`,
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

  async preview(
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

  async publish(
    request: Extract<GitHubPullRequestRequest, { action: 'publish' }>
  ): Promise<GitHubReply<'publish'>> {
    return this.pushBranch(request, await this.approvedBinding(request))
  }

  async create(
    request: Extract<GitHubPullRequestRequest, { action: 'createPullRequest' }>
  ): Promise<GitHubReply<'createPullRequest'>> {
    const binding = await this.approvedBinding(request)
    return { ok: true, pullRequest: await this.createPullRequest(request, binding) }
  }

  /** The connection to publish to, once the approval still describes what would be published. */
  private async approvedBinding(
    request: ItemRequest & { approval: GitHubApproval }
  ): Promise<GitHubBinding> {
    await this.validateApproval(request, request.approval)
    return this.connection.writableBinding(request.projectId)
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
      `${repositoryPath(binding)}/git/ref/heads/${encodeURIComponent(branch)}`,
      z.object({ object: z.object({ sha: z.string() }) })
    )
    if (remote.object.sha !== headCommit)
      throw new GitHubError('Publish the accepted commits before creating the pull request.')
    if (request.baseBranch === branch)
      throw new GitHubError('Choose a target branch different from the Work Item branch.')
    await this.client.api(
      `${repositoryPath(binding)}/branches/${encodeURIComponent(request.baseBranch)}`,
      z.object({ name: z.string() })
    )
    const created = await this.client
      .api(`${repositoryPath(binding)}/pulls`, remotePullRequestSchema, {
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
  private async context(request: ItemRequest): Promise<WorkItemContext> {
    const state = await this.saved.state()
    const item = projectWorkItem(state, request)
    const binding = await this.connection.binding(request.projectId)
    const record = (await this.store.read()).workItems[item.id]
    const linked =
      record?.projectId === item.projectId && record.repositoryId === binding.repositoryId
        ? record
        : undefined
    return { item, binding, linked, state }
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
      `${repositoryPath(binding)}/pulls?${query}`,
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
    await this.record(request, ({ timeline }) =>
      pullRequestTimelineEntries(timeline, binding.repositoryId, cached)
    )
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
}
