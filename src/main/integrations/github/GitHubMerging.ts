import { userMessage } from '../../UserFacingError.ts'
import { z } from 'zod'
import type {
  GitHubBinding,
  GitHubMergeMethod,
  GitHubMergeOptions,
  GitHubPullRequestRequest,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import {
  autoMergeBlocker,
  autoMergeRefusal,
  githubMergeMethodLabels,
  mergeBlocker
} from '../../../shared/integrations/github/mergeReadiness.ts'
import { removeAgentCredits } from '../../repository/removeAgentCredits.ts'
import { repositoryPath, type GitHubClient, type RemotePullRequest } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import { reviewEvidence, reviewedCommitFor } from './publishableWork.ts'
import {
  describePullRequest,
  type PullRequestLinks,
  type WorkItemContext
} from './PullRequestLinks.ts'

type MergeAction = 'mergePullRequest' | 'setAutoMerge'
type MergeRequest<Action extends MergeAction = MergeAction> = Extract<
  GitHubPullRequestRequest,
  { action: Action }
>

interface MergeTarget extends WorkItemContext {
  branch: string
  pr: RemotePullRequest
  options: GitHubMergeOptions
}

interface MergeOutcome {
  message: string
  current?: RemotePullRequest
  refusal?: string
}

const mergeMessageQuery = `query($owner: String!, $name: String!, $number: Int!, $method: PullRequestMergeMethod!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      viewerMergeHeadlineText(mergeType: $method)
      viewerMergeBodyText(mergeType: $method)
    }
  }
}`
const mergeMessageSchema = z.object({
  data: z.object({
    repository: z.object({
      pullRequest: z.object({
        viewerMergeHeadlineText: z.string(),
        viewerMergeBodyText: z.string()
      })
    })
  })
})
const enableAutoMergeMutation = `mutation($id: ID!, $method: PullRequestMergeMethod!, $head: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $head }) {
    clientMutationId
  }
}`
const disableAutoMergeMutation = `mutation($id: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $id }) {
    clientMutationId
  }
}`
const mutationResultSchema = z.object({ data: z.unknown() })

/** Merges the pull requests of Work Items, or lets GitHub merge them once their requirements pass. */
export class GitHubMerging {
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly links: PullRequestLinks
  private readonly removeCredits: () => boolean

  constructor(
    client: GitHubClient,
    connection: GitHubConnection,
    links: PullRequestLinks,
    removeCredits: () => boolean
  ) {
    this.client = client
    this.connection = connection
    this.links = links
    this.removeCredits = removeCredits
  }

  async merge(request: MergeRequest<'mergePullRequest'>): Promise<GitHubReply<'mergePullRequest'>> {
    const target = await this.target(request)
    if (!target.options.methods.includes(request.method))
      throw new GitHubError(
        `This repository does not allow “${githubMergeMethodLabels[request.method]}”.`
      )
    const blocker = mergeBlocker(describePullRequest(target.pr))
    if (blocker) throw new GitHubError(blocker)
    const merged = await this.mergeNow(target.binding, target.pr, request.method)
    return this.reply(request, target, { message: 'Pull request merged.', current: merged })
  }

  async setAutoMerge(request: MergeRequest<'setAutoMerge'>): Promise<GitHubReply<'setAutoMerge'>> {
    const target = await this.target(request)
    const { item, state, binding, branch, pr, options } = target
    if (!request.enabled) {
      await this.client.api('graphql', mutationResultSchema, {
        query: disableAutoMergeMutation,
        variables: { id: pr.node_id }
      })
      return this.reply(request, target, { message: 'Auto-merge cancelled.' })
    }
    const review = reviewEvidence(item, state.conversations)
    const blocker = autoMergeBlocker(
      describePullRequest(pr),
      options,
      reviewedCommitFor(review, target.linked?.cached?.openedWithoutReview)
    )
    if (blocker) throw new GitHubError(blocker)
    if (!options.methods.includes(binding.mergeMethod))
      throw new GitHubError(
        'This repository does not allow the Project’s default merge method. Change it in Project settings.'
      )
    return this.reply(request, target, await this.enableAutoMerge(binding, branch, pr))
  }

  /** Lets GitHub merge the reviewed commit, leaving the pull request open on refusal. */
  async enableAutoMerge(
    binding: GitHubBinding,
    branch: string,
    pr: RemotePullRequest
  ): Promise<MergeOutcome> {
    try {
      await this.client.api('graphql', mutationResultSchema, {
        query: enableAutoMergeMutation,
        variables: { id: pr.node_id, method: binding.mergeMethod.toUpperCase(), head: pr.head.sha }
      })
      return {
        message: 'Auto-merge enabled. GitHub merges the pull request once its requirements pass.'
      }
    } catch (error) {
      if (!binding.autoMerge) throw error
      const refusal = userMessage(error, 'Could not enable auto-merge.')
      // A failed refresh gives no evidence that the pull request can merge right now.
      const current = await this.links
        .read(binding, branch, pr.number)
        .catch(() => ({ ...pr, mergeable_state: undefined }))
      if (current.head.sha !== pr.head.sha || current.base.ref !== pr.base.ref) throw error
      return { current, refusal, message: autoMergeRefusal(describePullRequest(current), refusal) }
    }
  }

  /** The pull request that the user saw, if it still has the same commits. */
  private async target(request: MergeRequest): Promise<MergeTarget> {
    const context = await this.links.context(request)
    const { item, binding, linked } = context
    if (!item.workspace || !linked)
      throw new GitHubError('Link this Work Item’s pull request before merging.')
    const { branch } = item.workspace
    const options = await this.connection.mergeOptions(binding)
    const pr = await this.links.read(binding, branch, linked.number)
    if (pr.head.sha !== request.headCommit)
      throw new GitHubError('The pull request changed. Refresh and check it before merging.')
    return { ...context, branch, pr, options }
  }

  private async reply(
    request: MergeRequest,
    { binding, branch, pr }: MergeTarget,
    { message, current, refusal }: MergeOutcome
  ): Promise<GitHubReply<MergeAction>> {
    const updated = current ?? (await this.links.read(binding, branch, pr.number))
    return {
      ok: true,
      pullRequest: await this.links.save(request, binding, updated, { autoMergeRefusal: refusal }),
      message
    }
  }

  /** Merges a pull request and describes it from that answer, because a read may still say open. */
  private async mergeNow(
    binding: GitHubBinding,
    pr: RemotePullRequest,
    method: GitHubMergeMethod
  ): Promise<RemotePullRequest> {
    const message =
      method !== 'rebase' && this.removeCredits()
        ? await this.messageWithoutCredits(binding, pr.number, method)
        : null
    await this.client.api(
      `${repositoryPath(binding)}/pulls/${pr.number}/merge`,
      z.object({ merged: z.literal(true) }),
      { merge_method: method, sha: pr.head.sha, ...message },
      'PUT'
    )
    return { ...pr, state: 'closed', merged_at: new Date().toISOString(), auto_merge: null }
  }

  /** GitHub's default merge message without agent credits, or null if it has none. */
  private async messageWithoutCredits(
    binding: GitHubBinding,
    number: number,
    method: Exclude<GitHubMergeMethod, 'rebase'>
  ): Promise<{ commit_title: string; commit_message: string } | null> {
    const { data } = await this.client.api('graphql', mergeMessageSchema, {
      query: mergeMessageQuery,
      variables: {
        owner: binding.owner,
        name: binding.repository,
        number,
        method: method.toUpperCase()
      }
    })
    const { viewerMergeHeadlineText: title, viewerMergeBodyText: body } =
      data.repository.pullRequest
    const cleaned = removeAgentCredits(body)
    return cleaned === body ? null : { commit_title: title, commit_message: cleaned }
  }
}
