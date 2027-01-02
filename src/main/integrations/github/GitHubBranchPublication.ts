import { userMessage } from '../../UserFacingError.ts'
import type {
  GitHubBinding,
  GitHubBranchPublicationStatus,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import type { WorkItemData, WorkItemWorkspace } from '../../../shared/projects.ts'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import type { BranchPushes } from './BranchPushes.ts'
import type { GitHubClient } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import type { ItemRequest } from './PullRequestLinks.ts'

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

interface GitHubBranchPublicationOptions {
  workspace: GitHubWorkspace
  pushes: BranchPushes
}

/** Reports the state of a Work Item branch on GitHub. */
export class GitHubBranchPublication {
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly projects: ProjectService
  private readonly workspace: GitHubWorkspace
  private readonly pushes: BranchPushes
  private readonly saved: SavedState

  constructor(
    client: GitHubClient,
    connection: GitHubConnection,
    projects: ProjectService,
    persistence: PersistenceService,
    { workspace, pushes }: GitHubBranchPublicationOptions
  ) {
    this.client = client
    this.connection = connection
    this.projects = projects
    this.workspace = workspace
    this.pushes = pushes
    this.saved = new SavedState(persistence)
  }

  async reply(request: ItemRequest): Promise<GitHubReply<'branchStatus'>> {
    return { ok: true, publication: await this.status(request) }
  }

  private async local(request: ItemRequest): Promise<LocalBranch | null> {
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
    const binding = await this.connection.writableBinding(local.item.projectId)
    return { binding, target: await this.workspace.pushTarget(local.cwd, binding) }
  }

  private async status(request: ItemRequest): Promise<GitHubBranchPublicationStatus> {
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
      if (this.pushes.isRunning(request.workItemId))
        return {
          ...publication,
          state: 'publishing',
          message: 'Pushing to GitHub. Implementation can continue.'
        }
      const remote = await this.remote(local)
      publication.remoteCommit = await this.workspace.remoteHead(
        local.cwd,
        remote.target,
        publication.branch
      )
      if ((await this.client.account()).id !== remote.binding.accountId)
        throw new GitHubError('GitHub account changed. Refresh the branch status.')
      if (!publication.remoteCommit)
        return (await this.pushFailed(request))
          ? { ...publication, state: 'failed' }
          : {
              ...publication,
              state: 'unpublished',
              message: 'This branch exists only on this computer.'
            }
      await this.observe(request, local.cwd, remote.target, publication.branch)
      return publication.remoteCommit === local.headCommit && local.clean
        ? { ...publication, state: 'published', message: 'The branch is published and up to date.' }
        : {
            ...publication,
            state: 'unpushed',
            message: 'The branch is published. Local changes still need acceptance and pushing.'
          }
    } catch (error) {
      return {
        ...publication,
        state: (await this.pushFailed(request)) ? 'failed' : 'unknown',
        error: this.error(error)
      }
    }
  }

  private observe(
    { workItemId }: ItemRequest,
    cwd: string,
    target: string,
    branch: string
  ): Promise<void> {
    return this.pushes.observed(
      workItemId,
      branch,
      async (commit) => (await this.workspace.remoteBranch(cwd, target, branch, commit)).hasCommit
    )
  }

  /** Whether the last push surely did not reach GitHub. Its receipt says why. */
  private async pushFailed({ workItemId }: ItemRequest): Promise<boolean> {
    return (await this.pushes.latest(workItemId))?.state === 'failed'
  }

  private error(error: unknown): string {
    return userMessage(
      error,
      'The branch could not be checked on GitHub. Refresh and retry. Local work is preserved.'
    )
  }
}
