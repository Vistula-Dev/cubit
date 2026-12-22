import { userMessage } from '../../UserFacingError.ts'
import {
  githubBranchRequestSchema,
  type GitHubBinding,
  type GitHubBranchPublicationStatus,
  type GitHubBranchRequest,
  type GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import type { WorkItemData, WorkItemWorkspace } from '../../../shared/projects.ts'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { GitHubClient, remoteRepositorySchema } from './GitHubClient.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'
import { GitHubWorkspace } from './GitHubWorkspace.ts'

interface LocalBranch {
  item: WorkItemData
  workspace: WorkItemWorkspace
  cwd: string
  headCommit: string
  clean: boolean
}
interface RemoteBranch {
  binding: GitHubBinding
  target: string
}

export class GitHubBranchPublication {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly projects: ProjectService
  private readonly workspace: GitHubWorkspace
  private readonly autoPublishEnabled: () => boolean
  private readonly changed: () => void
  private readonly operations = new Map<
    string,
    Promise<GitHubReply<GitHubBranchRequest['action']>>
  >()
  private readonly failures = new Map<string, string>()
  private readonly saved: SavedState

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    projects: ProjectService,
    persistence: PersistenceService,
    workspace = new GitHubWorkspace(),
    autoPublishEnabled: () => boolean = () => true,
    changed: () => void = () => {}
  ) {
    this.store = store
    this.client = client
    this.projects = projects
    this.workspace = workspace
    this.autoPublishEnabled = autoPublishEnabled
    this.changed = changed
    this.saved = new SavedState(persistence)
  }

  async request(input: unknown): Promise<GitHubReply<GitHubBranchRequest['action']>> {
    const parsed = githubBranchRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid branch publication request.' }
    const request = parsed.data
    if (request.action === 'branchStatus')
      return { ok: true, publication: await this.status(request) }
    const key = this.key(request)
    const running = this.operations.get(key)
    if (running) return running
    const operation = this.publish(request).finally(() => {
      this.operations.delete(key)
      this.changed()
    })
    this.operations.set(key, operation)
    return operation
  }

  workspaceCreated(workItemId: string): void {
    if (!this.autoPublishEnabled()) return
    void this.saved
      .item(workItemId)
      .then(async (item) => {
        if (item.workspace && this.autoPublishEnabled())
          await this.request({ action: 'publishBranch', projectId: item.projectId, workItemId })
      })
      .catch(() => undefined)
  }

  private key(request: GitHubBranchRequest): string {
    return `${request.projectId}/${request.workItemId}`
  }

  private async local(request: GitHubBranchRequest): Promise<LocalBranch | null> {
    const item = await this.saved.item(request.workItemId)
    if (item.projectId !== request.projectId)
      throw new GitHubError('Work Item was not found in this Project.')
    if (!item.workspace) return null
    const cwd = await this.projects.workspaces.directory(item.id)
    const inspected = await this.workspace.inspectBranch(cwd, item.workspace.baseCommit)
    if (inspected.branch !== item.workspace.branch)
      throw new GitHubError('Switch back to this Work Item’s recorded branch before publishing.')
    return {
      item,
      workspace: item.workspace,
      cwd,
      headCommit: inspected.headCommit,
      clean: inspected.clean
    }
  }

  private async remote(local: LocalBranch): Promise<RemoteBranch> {
    const binding = (await this.store.read()).projects[local.item.projectId]
    if (!binding)
      throw new GitHubError('Set up pull requests for this Project before publishing its branch.')
    if ((await this.client.account()).id !== binding.accountId)
      throw new GitHubError(
        'This Project is configured for another GitHub account. Set up pull requests again.'
      )
    const repository = await this.client.api(
      `/repos/${binding.owner}/${binding.repository}`,
      remoteRepositorySchema
    )
    if (repository.id !== binding.repositoryId || repository.permissions?.push === false)
      throw new GitHubError(
        'Repository identity or push access changed. Set up pull requests again.'
      )
    return { binding, target: await this.workspace.pushTarget(local.cwd, binding) }
  }

  private async status(
    request: GitHubBranchRequest,
    ignorePublishing = false
  ): Promise<GitHubBranchPublicationStatus> {
    const publication: GitHubBranchPublicationStatus = {
      state: 'unknown',
      branch: null,
      localCommit: null,
      remoteCommit: null
    }
    try {
      const local = await this.local(request)
      if (!local)
        return {
          ...publication,
          state: 'unpublished',
          message: 'A branch is created when implementation starts.'
        }
      publication.branch = local.workspace.branch
      publication.localCommit = local.headCommit
      if (!ignorePublishing && this.operations.has(this.key(request)))
        return {
          ...publication,
          state: 'publishing',
          message: 'Publishing the branch’s starting commit. Implementation can continue.'
        }
      const remote = await this.remote(local)
      publication.remoteCommit = await this.workspace.remoteHead(
        local.cwd,
        remote.target,
        publication.branch
      )
      if ((await this.client.account()).id !== remote.binding.accountId)
        throw new GitHubError('GitHub account changed. Refresh the branch status.')
      if (!publication.remoteCommit) {
        const error = this.failures.get(this.key(request))
        return {
          ...publication,
          state: error ? 'failed' : 'unpublished',
          ...(error
            ? { error }
            : { message: 'This branch exists locally and has not been published.' })
        }
      }
      this.failures.delete(this.key(request))
      return publication.remoteCommit === local.headCommit && local.clean
        ? { ...publication, state: 'published', message: 'The branch is published and up to date.' }
        : {
            ...publication,
            state: 'unpushed',
            message: 'The branch is published. Local changes still need acceptance and pushing.'
          }
    } catch (error) {
      const failed = this.failures.get(this.key(request))
      return failed
        ? {
            ...publication,
            state: 'failed',
            error: failed,
            message: `${this.error(error)} The remote outcome is unverified; refresh before retrying.`
          }
        : { ...publication, state: 'unknown', error: this.error(error) }
    }
  }

  private async publish(
    request: GitHubBranchRequest
  ): Promise<GitHubReply<GitHubBranchRequest['action']>> {
    const key = this.key(request)
    try {
      const local = await this.local(request)
      if (!local)
        throw new GitHubError('Start implementation to create this Work Item’s branch first.')
      const remote = await this.remote(local)
      const branch = local.workspace.branch
      const existing = await this.workspace.remoteHead(local.cwd, remote.target, branch)
      if (existing) return { ok: true, publication: await this.status(request, true) }
      const currentBinding = (await this.store.read()).projects[request.projectId]
      if (
        JSON.stringify(currentBinding) !== JSON.stringify(remote.binding) ||
        (await this.client.account()).id !== remote.binding.accountId
      )
        throw new GitHubError('GitHub configuration changed. Refresh before publishing the branch.')
      if ((await this.workspace.pushTarget(local.cwd, remote.binding)) !== remote.target)
        throw new GitHubError('The push destination changed. Refresh before publishing the branch.')
      await this.workspace.createBranch(
        local.cwd,
        remote.target,
        branch,
        local.workspace.baseCommit
      )
      this.failures.delete(key)
      return { ok: true, publication: await this.status(request, true) }
    } catch (error) {
      const message = this.error(error)
      this.failures.set(key, message)
      const publication = await this.status(request, true)
      if (publication.state === 'published') return { ok: true, publication }
      return { ok: false, error: message, publication }
    }
  }

  private error(error: unknown): string {
    return userMessage(
      error,
      'Branch publication could not be verified. Refresh and retry. Local work is preserved.'
    )
  }
}
