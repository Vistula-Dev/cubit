import { getCurrentWorkItemTimeline } from '../../../shared/workItems/workItemTimeline.ts'
import { reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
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
import { z } from 'zod'
import { repositoryPath, type GitHubClient } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'
import type { BranchComparison, GitHubWorkspace } from './GitHubWorkspace.ts'
import type { ItemRequest } from './PullRequestLinks.ts'

interface LocalBranch {
  item: WorkItemData
  workspace: WorkItemWorkspace
  cwd: string
  headCommit: string
  stagedOnly: boolean
  changedFiles: number
}
interface RemoteBranch {
  binding: GitHubBinding
  target: string
}

interface GitHubBranchPublicationOptions {
  workspace: GitHubWorkspace
  pushes: BranchPushes
  autoPublishEnabled: () => boolean
}

/** Publishes the branches of new Work Items and reports the state of a branch on GitHub. */
export class GitHubBranchPublication {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly projects: ProjectService
  private readonly workspace: GitHubWorkspace
  private readonly autoPublishEnabled: () => boolean
  private readonly pushes: BranchPushes
  private readonly saved: SavedState

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    projects: ProjectService,
    persistence: PersistenceService,
    { workspace, pushes, autoPublishEnabled }: GitHubBranchPublicationOptions
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.projects = projects
    this.workspace = workspace
    this.autoPublishEnabled = autoPublishEnabled
    this.pushes = pushes
    this.saved = new SavedState(persistence)
  }

  async reply(request: ItemRequest): Promise<GitHubReply<'branchStatus'>> {
    return { ok: true, publication: await this.status(request) }
  }

  /** Publishes the starting commit of the branch, if the Project is connected to GitHub. */
  async publish({ projectId, workItemId }: ItemRequest): Promise<void> {
    const { workspace } = await this.saved.item(workItemId)
    const binding = (await this.store.read()).projects[projectId]
    if (!workspace || !binding) return
    const { branch, baseCommit } = workspace
    await this.pushes.push({
      projectId,
      workItemId,
      approval: { headCommit: baseCommit, branch, binding },
      createsBranch: true
    })
  }

  workspaceCreated(workItemId: string): void {
    if (!this.autoPublishEnabled()) return
    void this.saved
      .item(workItemId)
      .then(async (item) => {
        if (item.workspace && this.autoPublishEnabled())
          await this.publish({ projectId: item.projectId, workItemId })
      })
      .catch(reportUnexpectedError)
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
      stagedOnly: inspected.stagedOnly,
      changedFiles: inspected.changedFiles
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
      ahead: null,
      behind: null,
      acceptedCommit: null,
      latestVersion: null,
      stagedOnly: false,
      changedFiles: null,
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
      publication.changedFiles = local.changedFiles
      publication.stagedOnly = local.stagedOnly
      const timeline = getCurrentWorkItemTimeline(local.item.timeline)
      const accepted = timeline.findLast(
        (entry) => entry.type === 'implementation_accepted' || entry.type === 'review_prepared'
      )
      publication.acceptedCommit = accepted?.payload?.commit ?? null
      const version = timeline.findLast((entry) => entry.type === 'version_saved')
      if (version)
        publication.latestVersion = {
          number: version.payload.number,
          commit: version.payload.commit,
          accepted: !!accepted && timeline.indexOf(accepted) > timeline.indexOf(version)
        }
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
              message: 'This branch exists locally and has not been published.'
            }
      const head = publication.remoteCommit
      const compare = (commit: string): Promise<BranchComparison> =>
        this.compare(local, remote.binding, commit, head)
      const counts = await compare(local.headCommit)
      await this.pushes.observed(
        request.workItemId,
        publication.branch,
        async (commit) => (commit === local.headCommit ? counts : await compare(commit)).ahead === 0
      )
      const state = counts.behind
        ? counts.ahead
          ? 'diverged'
          : 'behind'
        : counts.ahead
          ? 'unpushed'
          : 'published'
      return { ...publication, ...counts, state }
    } catch (error) {
      return {
        ...publication,
        state: (await this.pushFailed(request)) ? 'failed' : 'unknown',
        error: this.error(error)
      }
    }
  }

  private async compare(
    local: LocalBranch,
    binding: GitHubBinding,
    commit: string,
    head: string
  ): Promise<BranchComparison> {
    const known = await this.workspace.compareLocal(local.cwd, commit, head)
    if (known) return known

    // GitHub may not know our tip either. Compare from the branch's starting
    // commit and subtract commits present on both sides, including merges.
    const base = local.workspace.baseCommit
    const ours = new Set(
      (await this.workspace.git(local.cwd, ['rev-list', base + '..' + commit]))
        .split('\n')
        .filter(Boolean)
    )
    const path = repositoryPath(binding) + '/compare/' + base + '...' + head
    let shared = 0
    for (let page = 1; ; page++) {
      const result = await this.client.api(
        path + '?per_page=100&page=' + page,
        z.object({
          ahead_by: z.number().int().nonnegative(),
          behind_by: z.number().int().nonnegative(),
          commits: z.array(z.object({ sha: z.string() }))
        })
      )
      for (const { sha } of result.commits) if (ours.has(sha)) shared++
      if (!ours.size || page * 100 >= result.ahead_by)
        return { ahead: ours.size + result.behind_by - shared, behind: result.ahead_by - shared }
    }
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
