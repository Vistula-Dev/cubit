import {
  autoMergeRefusal,
  draftAutoMergeReason
} from '../../../shared/integrations/github/mergeReadiness.ts'
import { effectivePreference } from '../../../shared/projectOverrides.ts'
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
import type { OperationReceipt } from '../../../shared/operationReceipt.ts'
import type { Preferences } from '../../../shared/settings.ts'
import { getWorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'
import { latestTimelineEntry } from '../../../shared/workItems/workItemTimeline.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { gitHubRemotes } from '../../repository/git.ts'
import { removeAgentCredits } from '../../repository/removeAgentCredits.ts'
import { userMessage } from '../../UserFacingError.ts'
import type { BranchPushes } from './BranchPushes.ts'
import {
  remotePullRequestSchema,
  repositoryPath,
  type GitHubClient,
  type RemotePullRequest
} from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubMerging } from './GitHubMerging.ts'
import type { GitHubStore } from './GitHubStore.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import {
  autoMergeExclusion,
  withoutReview,
  reviewEvidence,
  reviewedCommitFor,
  summaryInput,
  type PublishableWork
} from './publishableWork.ts'
import {
  buildPullRequestDescription,
  type PullRequestSummaries,
  type PullRequestSummaryInput
} from './pullRequestDescription.ts'
import type { ItemRequest, PullRequestLinks, WorkItemContext } from './PullRequestLinks.ts'
import type { PullRequestRequirements } from './PullRequestRequirements.ts'

function autoMergeReason(
  review: PublishableWork['review'],
  pr: GitHubPullRequest
): string | undefined {
  if (pr.autoMerge) return undefined
  if (pr.draft) return draftAutoMergeReason
  if (pr.openedWithoutReview) return review.exclusion ?? withoutReview
  const exclusion = autoMergeExclusion(review, pr.headCommit)
  if (exclusion) return exclusion
  return pr.autoMergeRefusal ? autoMergeRefusal(pr, pr.autoMergeRefusal) : undefined
}

export interface PullRequestOptions {
  workspace: GitHubWorkspace
  pushes: BranchPushes
  runActive: () => boolean
  preferences: () => Preferences
  removeCredits: () => boolean
  summarize: (input: PullRequestSummaryInput, workItemId: string) => Promise<PullRequestSummaries>
}

const pullRequestStatesSchema = z.object({
  data: z.object({
    repository: z.record(
      z.string(),
      // Null when GitHub no longer has the pull request.
      z.object({ number: z.number(), state: z.enum(['OPEN', 'CLOSED', 'MERGED']) }).nullable()
    )
  })
})

/** Only a push that GitHub shows is a success. The receipt keeps every other result. */
function pushReply(receipt: OperationReceipt | null): GitHubReply<'publish'> {
  return !receipt || receipt.state === 'confirmed'
    ? { ok: true }
    : { ok: false, error: receipt.error ?? 'The push did not complete.' }
}

/** Publishes the accepted work of Work Items and follows their pull requests. */
export class GitHubPullRequests {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly links: PullRequestLinks
  private readonly merging: GitHubMerging
  private readonly requirements: PullRequestRequirements
  private readonly projects: ProjectService
  private readonly options: PullRequestOptions
  private readonly summaryCache = new Map<
    string,
    { source: string; summaries: Promise<PullRequestSummaries> }
  >()

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    links: PullRequestLinks,
    merging: GitHubMerging,
    requirements: PullRequestRequirements,
    projects: ProjectService,
    options: PullRequestOptions
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.links = links
    this.merging = merging
    this.requirements = requirements
    this.projects = projects
    this.options = options
  }

  async list(request: ItemRequest): Promise<GitHubReply<'pullRequests'>> {
    const { item, binding } = await this.links.context(request)
    const recent = await this.client.api(
      `${repositoryPath(binding)}/pulls?state=all&sort=updated&direction=desc&per_page=100`,
      z.array(remotePullRequestSchema)
    )
    const linkable = (pr: RemotePullRequest): boolean =>
      pr.head.ref === item.workspace?.branch &&
      pr.head.repo?.id === binding.repositoryId &&
      pr.base.repo.id === binding.repositoryId
    const older =
      item.workspace && !recent.some(linkable)
        ? await this.links.find(binding, item.workspace.branch)
        : null
    if ((await this.client.account()).id !== binding.accountId)
      throw new GitHubError('GitHub account changed. Refresh before searching pull requests again.')
    return {
      ok: true,
      pullRequests: [...(older ? [older] : []), ...recent].map((pr) => ({
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        state: pr.merged_at ? 'merged' : pr.state,
        draft: pr.draft,
        headBranch: pr.head.ref,
        baseBranch: pr.base.ref,
        linkable: linkable(pr)
      }))
    }
  }

  async link(
    request: Extract<GitHubPullRequestRequest, { action: 'linkPullRequest' }>
  ): Promise<GitHubReply<'linkPullRequest'>> {
    const { item, binding } = await this.links.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    const pr = await this.links.read(binding, item.workspace.branch, request.number)
    return { ok: true, pullRequest: await this.links.save(request, binding, pr) }
  }

  async sync(
    request: Extract<GitHubPullRequestRequest, { action: 'syncWorkItem' }>
  ): Promise<GitHubReply<'syncWorkItem'>> {
    const connection = await this.store.read()
    if (!connection.projects[request.projectId]) {
      const item = await this.links.workItem(request)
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
      const context = await this.links.context(request)
      const { item, binding, state } = context
      linked = context.linked
      if (!item.workspace) return { ok: true, connected: true, branch: null, pullRequest: null }
      const { branch } = item.workspace
      const number = linked?.number ?? (await this.links.find(binding, branch))?.number
      if (!number) return { ok: true, connected: true, branch, pullRequest: null }
      const pr = await this.links.read(binding, branch, number)
      const pullRequest = await this.links.save(request, binding, pr)
      if (pullRequest.state !== 'open') return { ok: true, connected: true, branch, pullRequest }
      const review = reviewEvidence(item, state.conversations)
      const [mergeOptions, requirements] = await Promise.all([
        this.connection.mergeOptions(binding),
        this.requirements.read(binding, pullRequest.number)
      ])
      return {
        ok: true,
        connected: true,
        branch,
        pullRequest,
        merge: {
          ...mergeOptions,
          defaultMethod: binding.mergeMethod,
          reviewedCommit: reviewedCommitFor(review, pullRequest.openedWithoutReview),
          autoMergeReason: binding.autoMerge ? autoMergeReason(review, pullRequest) : undefined
        },
        requirements
      }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Could not synchronize pull request.'),
        pullRequest: linked?.cached ?? null
      }
    }
  }

  /** Finds the pull requests of a Project that were merged, closed or reopened, in one request. */
  async syncProject(projectId: string, changed: () => void): Promise<GitHubReply<'syncProject'>> {
    const links = await this.links.unmerged(projectId)
    if (!links.length) return { ok: true }
    const binding = await this.connection.binding(projectId)
    const numbers = new Set(links.map(({ number }) => number))
    const fields = [...numbers].map(
      (number) => `pr${number}: pullRequest(number: ${number}) { number state }`
    )
    const { data } = await this.client.query(pullRequestStatesSchema, {
      query: `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { ${fields.join(' ')} }
}`,
      variables: { owner: binding.owner, name: binding.repository }
    })
    const outdated = links.filter(({ number, state }) => {
      const current = data.repository[`pr${number}`]
      return current && current.state.toLowerCase() !== state
    })
    const replies = await Promise.all(
      outdated.map(({ workItemId }) => this.sync({ action: 'syncWorkItem', projectId, workItemId }))
    )
    // Views check again when told, so an answer that is still out of date must not tell them.
    if (
      replies.some((reply, index) => reply.ok && reply.pullRequest?.state !== outdated[index].state)
    )
      changed()
    const failed = replies.find((reply) => !reply.ok)
    return failed ? { ok: false, error: failed.error } : { ok: true }
  }

  /** Refuses to publish anything but the clean, accepted and reviewed state of a branch. */
  private async assertPublishable(
    request: ItemRequest,
    skipReview: boolean
  ): Promise<PublishableWork> {
    const { item, binding, state } = await this.links.context(request)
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
    const project = state.projects.find(({ id }) => id === item.projectId)
    if (!project) throw new GitHubError('Project was not found.')
    return { project, item, workspace, binding, accepted, review, implementation, branch }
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
      autoMergeReason: binding.autoMerge
        ? skipReview
          ? withoutReview
          : (autoMergeExclusion(work.review, branch.headCommit) ?? undefined)
        : undefined,
      title: item.name,
      body: metadataOnly ? '' : await this.description(work, skipReview),
      commits: branch.commits,
      defaultTargetBranch:
        this.options.preferences()['github.pullRequestTarget'] === 'work-item-source'
          ? (workspace.sourceBranch ?? binding.baseBranch)
          : binding.baseBranch
    }
  }

  private async description(work: PublishableWork, skipReview: boolean): Promise<string> {
    const { item, review, accepted } = work
    const input = await summaryInput(work)
    // Resolve the model before looking up a cached description.
    const target =
      effectivePreference(
        this.options.preferences(),
        work.project,
        'git.pullRequestSummaryTarget'
      ) ?? input.target
    const summaries = await this.pullRequestSummaries(item.id, { ...input, target })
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
    const summaries = this.options.summarize(input, workItemId)
    const entry = { source, summaries }
    this.summaryCache.set(workItemId, entry)
    try {
      return await summaries
    } catch (error) {
      if (this.summaryCache.get(workItemId) === entry) this.summaryCache.delete(workItemId)
      throw error
    }
  }

  /** Refuses an approval that no longer describes what would be published. */
  async validateApproval(request: ItemRequest, approval: GitHubApproval): Promise<void> {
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
    const { projectId, workItemId, approval } = request
    return pushReply(
      await this.options.pushes.push({ projectId, workItemId, approval, createsBranch: false })
    )
  }

  async retryPush(request: ItemRequest): Promise<GitHubReply<'retryPush'>> {
    return pushReply(await this.options.pushes.retry(request))
  }

  async create(
    request: Extract<GitHubPullRequestRequest, { action: 'createPullRequest' }>
  ): Promise<GitHubReply<'createPullRequest'>> {
    const binding = await this.approvedBinding(request)
    const { branch } = request.approval
    const existing = await this.links.find(binding, branch)
    if (existing)
      return { ok: true, pullRequest: await this.links.save(request, binding, existing) }
    const { item, state } = await this.links.context(request)
    const review = reviewEvidence(item, state.conversations)
    const created = await this.createPullRequest(request, binding)
    const pullRequest = await this.links.save(request, binding, created, {
      openedWithoutReview:
        request.approval.skipReview || review.reviewedCommit !== created.head.sha ? true : undefined
    })
    if (
      !binding.autoMerge ||
      request.draft ||
      created.head.sha !== request.approval.headCommit ||
      pullRequest.state !== 'open' ||
      pullRequest.autoMerge
    )
      return { ok: true, pullRequest }
    if (autoMergeReason(review, pullRequest)) return { ok: true, pullRequest }
    let outcome
    try {
      outcome = await this.merging.enableAutoMerge(binding, branch, created)
    } catch (error) {
      const reason = userMessage(error, 'Enable it from the pull request.')
      return { ok: true, pullRequest, message: `Created without auto-merge. ${reason}` }
    }
    const current = outcome.current ?? (await this.links.read(binding, branch, created.number))
    return {
      ok: true,
      pullRequest: await this.links.save(request, binding, current, {
        autoMergeRefusal: outcome.refusal
      }),
      ...(outcome.refusal ? { message: outcome.message } : {})
    }
  }

  /** The connection to publish to, once the approval still describes what would be published. */
  private async approvedBinding(
    request: ItemRequest & { approval: GitHubApproval }
  ): Promise<GitHubBinding> {
    await this.validateApproval(request, request.approval)
    return this.connection.writableBinding(request.projectId)
  }

  private async createPullRequest(
    request: Extract<GitHubPullRequestRequest, { action: 'createPullRequest' }>,
    binding: GitHubBinding
  ): Promise<RemotePullRequest> {
    const { branch, headCommit } = request.approval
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
    return this.client
      .api(`${repositoryPath(binding)}/pulls`, remotePullRequestSchema, {
        title: request.title,
        body: this.options.removeCredits() ? removeAgentCredits(request.body) : request.body,
        head: branch,
        base: request.baseBranch,
        draft: request.draft
      })
      .catch(async (error: unknown) => {
        // A timed-out creation may have succeeded on GitHub; reconcile before allowing a retry.
        const recovered = await this.links.find(binding, branch).catch(() => null)
        if (!recovered) throw error
        return recovered
      })
  }
}
