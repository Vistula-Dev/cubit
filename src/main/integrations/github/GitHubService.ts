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
import { PersistenceService } from '../../persistence/PersistenceService.ts'
import { ProjectService } from '../../projects/ProjectService.ts'
import { GitHubAuth } from './GitHubAuth.ts'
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
import { GitHubWorkspace } from './GitHubWorkspace.ts'
import { GitHubError } from './GitHubError.ts'

type ItemRequest = Extract<GitHubRequest, { workItemId: string }>
interface WorkItemContext {
  item: WorkItemData
  binding: GitHubBinding
  token: string
  linked: GitHubDocument['workItems'][string] | undefined
  state: PersistedAppState
}

export class GitHubService {
  private readonly auth: GitHubAuth
  private readonly publishing = new Set<string>()
  private mutating = false
  constructor(
    private readonly store: GitHubStore,
    private readonly client: GitHubClient,
    private readonly projects: ProjectService,
    private readonly persistence: PersistenceService,
    private readonly workspace = new GitHubWorkspace(),
    private readonly runActive: () => boolean = () => false
  ) {
    this.auth = new GitHubAuth(store, client)
  }

  async request(input: unknown): Promise<GitHubReply> {
    const parsed = githubRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid GitHub integration request.' }
    const request = parsed.data
    const mutation = !['account', 'project', 'workItem', 'preview'].includes(request.action)
    if (mutation && this.mutating)
      return {
        ok: false,
        error: 'Another GitHub action is running. Wait for it to finish and retry.'
      }
    if (mutation) this.mutating = true
    try {
      switch (request.action) {
        case 'account':
          return { ok: true, ...(await this.auth.status()) }
        case 'signIn':
          this.assertIdle()
          await this.auth.start(request.clientId)
          return { ok: true, ...(await this.auth.status()) }
        case 'pollSignIn':
          this.assertIdle()
          await this.auth.poll()
          return { ok: true, ...(await this.auth.status()) }
        case 'signOut':
          this.assertIdle()
          await this.auth.signOut()
          return { ok: true, ...(await this.auth.status()) }
        case 'project': {
          const state = await this.store.read()
          const cwd = await this.projects.executionDirectory(request.projectId)
          return {
            ok: true,
            binding: state.projects[request.projectId] ?? null,
            remotes: await this.workspace.remotes(cwd)
          }
        }
        case 'bind':
          return await this.bind(request)
        case 'unbind':
          this.assertIdle()
          await this.projects.executionDirectory(request.projectId)
          await this.store.update((state) => {
            const projects = { ...state.projects }
            delete projects[request.projectId]
            return { ...state, projects }
          })
          return { ok: true, binding: null }
        case 'workItem':
          return await this.sync(request)
        case 'preview':
          return { ok: true, preview: await this.preview(request) }
        case 'linkPullRequest':
          return await this.link(request)
        case 'publish':
        case 'createPullRequest':
          return await this.publish(request)
      }
      return { ok: false, error: 'Unsupported GitHub operation.' }
    } catch (error) {
      if (request.action === 'workItem') {
        const stored = await this.store.read().catch(() => null)
        const linked = stored?.workItems[request.workItemId]
        const binding = stored?.projects[request.projectId]
        if (
          linked?.projectId === request.projectId &&
          linked.repositoryId === binding?.repositoryId &&
          binding?.accountId === stored?.account?.id
        )
          return {
            ok: false,
            error: error instanceof GitHubError ? error.message : 'GitHub synchronization failed.',
            pullRequest: linked.cached
          }
      }
      return {
        ok: false,
        error:
          error instanceof GitHubError
            ? error.message
            : 'GitHub integration operation failed. Refresh and retry.'
      }
    } finally {
      if (mutation) this.mutating = false
    }
  }

  private assertIdle(): void {
    if (this.publishing.size)
      throw new GitHubError('Wait for GitHub publication to finish before changing the connection.')
  }

  private async bind(request: Extract<GitHubRequest, { action: 'bind' }>): Promise<GitHubReply> {
    this.assertIdle()
    const token = await this.store.token()
    const account = (await this.store.read()).account!
    const remotes = await this.workspace.remotes(
      await this.projects.executionDirectory(request.projectId)
    )
    const remote = remotes.find(({ name }) => name === request.remote)
    if (!remote) throw new GitHubError('Choose a GitHub push remote from this Project repository.')
    const repository = await this.client.api(
      `/repos/${remote.owner}/${remote.repository}`,
      token,
      remoteRepositorySchema
    )
    await this.client.api(
      `/repos/${remote.owner}/${remote.repository}/branches/${encodeURIComponent(request.baseBranch)}`,
      token,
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
    await this.store.update((state) => {
      if (state.account?.id !== account.id)
        throw new GitHubError('GitHub account changed. Connect the repository again.')
      return { ...state, projects: { ...state.projects, [request.projectId]: binding } }
    })
    return { ok: true, binding, remotes }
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
    const token = await this.store.token()
    if (binding.accountId !== stored.account?.id)
      throw new GitHubError(
        'This Project belongs to another GitHub account. Reconnect its repository in Project settings.'
      )
    const record = stored.workItems[item.id]
    const linked =
      record?.projectId === item.projectId && record.repositoryId === binding.repositoryId
        ? record
        : undefined
    return { item, binding, token, linked, state: state.value }
  }

  private path(binding: GitHubBinding): string {
    return `/repos/${binding.owner}/${binding.repository}`
  }

  private async find(
    binding: GitHubBinding,
    branch: string,
    token: string
  ): Promise<RemotePullRequest | null> {
    const query = new URLSearchParams({
      state: 'all',
      head: `${binding.owner}:${branch}`,
      base: binding.baseBranch,
      per_page: '100',
      sort: 'created',
      direction: 'desc'
    })
    const prs = await this.client.api(
      `${this.path(binding)}/pulls?${query}`,
      token,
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

  private async sync(
    request: Extract<GitHubRequest, { action: 'workItem' }>
  ): Promise<GitHubReply> {
    const connection = await this.store.read()
    if (!connection.account || !connection.projects[request.projectId]) {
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
        message: connection.account
          ? 'Connect this Project’s repository in Project settings.'
          : 'Sign in under Settings → Integrations to connect GitHub.'
      }
    }
    const { item, binding, token, linked } = await this.context(request)
    if (!item.workspace) return { ok: true, connected: true, branch: null, pullRequest: null }
    try {
      const pr = linked
        ? await this.client.api(
            `${this.path(binding)}/pulls/${linked.number}`,
            token,
            remotePullRequestSchema
          )
        : await this.find(binding, item.workspace.branch, token)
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
        error: error instanceof GitHubError ? error.message : 'Could not synchronize pull request.',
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
  ): Promise<GitHubReply> {
    const { item, binding, token } = await this.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    const pr = await this.client.api(
      `${this.path(binding)}/pulls/${request.number}`,
      token,
      remotePullRequestSchema
    )
    this.assertPullRequest(pr, binding, item.workspace.branch)
    return { ok: true, pullRequest: await this.save(request, binding, pr) }
  }

  private async preview(request: ItemRequest): Promise<GitHubPreview> {
    const { item, binding, state } = await this.context(request)
    if (!item.workspace)
      throw new GitHubError('Start implementation to create this Work Item’s branch first.')
    if (
      this.runActive() ||
      state.conversations.some(
        (conversation) =>
          conversation.workItemId === item.id && isConversationTurnActive(conversation.turns.at(-1))
      )
    )
      throw new GitHubError(
        'Wait for active implementation and verification to finish before publishing.'
      )
    if (
      !['implementation_complete', 'review', 'completed'].includes(
        getWorkItemLifecycle(item.timeline, item.implementationRuns)
      )
    )
      throw new GitHubError('Accept the implementation before publishing its changes.')
    const cwd = await this.projects.workItemExecutionDirectory(item.id)
    const inspected = await this.workspace.inspect(cwd, item.workspace.baseCommit)
    const accepted = item.timeline.findLast((entry) => entry.type === 'implementation_accepted')
    if (
      accepted?.type !== 'implementation_accepted' ||
      accepted.payload?.commit !== inspected.headCommit ||
      !inspected.clean ||
      inspected.branch !== item.workspace.branch
    )
      throw new GitHubError(
        'The branch has changed since acceptance. Accept the current implementation before publishing.'
      )
    const remotes = await this.workspace.remotes(cwd)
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
    const checks = item.timeline
      .filter((entry) => entry.type === 'check_successful' || entry.type === 'check_failed')
      .filter((entry) => entry.agentRunId === accepted.agentRunId)
      .map((entry) => `- ${entry.description}`)
      .join('\n')
    return {
      approval: { headCommit: inspected.headCommit, branch: inspected.branch, binding },
      title: item.name,
      body: `## Work Item\n\n${item.description}\n\n## Implementation\n\n${accepted.payload.output}\n\n## Verification\n\n${checks || 'No verification results recorded.'}`.slice(
        0,
        65000
      ),
      commits: inspected.commits,
      changedFiles: inspected.changedFiles
    }
  }

  private async validateApproval(request: ItemRequest, approval: GitHubApproval): Promise<void> {
    const current = (await this.preview(request)).approval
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
      const { binding, token } = await this.context(request)
      const repository = await this.client.api(this.path(binding), token, remoteRepositorySchema)
      if (repository.id !== binding.repositoryId)
        throw new GitHubError(
          'Repository identity changed. Reconnect the Project before publishing.'
        )
      if (request.action === 'publish') {
        await this.workspace.push(
          await this.projects.workItemExecutionDirectory(request.workItemId),
          request.approval,
          token
        )
        return { ok: true, message: 'Accepted commits published to GitHub.' }
      }
      const existing = await this.find(binding, request.approval.branch, token)
      if (existing)
        return {
          ok: true,
          pullRequest: await this.save(request, binding, existing),
          message: 'Existing pull request linked.'
        }
      const remote = await this.client.api(
        `${this.path(binding)}/git/ref/heads/${encodeURIComponent(request.approval.branch)}`,
        token,
        z.object({ object: z.object({ sha: z.string() }) })
      )
      if (remote.object.sha !== request.approval.headCommit)
        throw new GitHubError('Publish the accepted commits before creating the pull request.')
      let pr: RemotePullRequest
      try {
        pr = await this.client.api(`${this.path(binding)}/pulls`, token, remotePullRequestSchema, {
          title: request.title,
          body: request.body,
          head: request.approval.branch,
          base: binding.baseBranch,
          draft: request.draft
        })
      } catch (error) {
        // A timed-out creation may have succeeded on GitHub; reconcile before allowing a retry.
        const recovered = await this.find(binding, request.approval.branch, token).catch(() => null)
        if (!recovered) throw error
        pr = recovered
      }
      return { ok: true, pullRequest: await this.save(request, binding, pr) }
    } finally {
      this.publishing.delete(request.workItemId)
    }
  }
}
