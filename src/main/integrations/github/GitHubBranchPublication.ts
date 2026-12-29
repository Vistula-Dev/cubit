import type { ActiveWork } from '../../../shared/activeWork.ts'
import { trackWorkItemOperation } from '../../workItems/workItemCommands.ts'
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
import type { GitHubClient } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'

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

interface PublishedWorkItem {
  projectId: string
  workItemId: string
}
/** What is known about the branch after publishing it, whether or not that worked. */
type PublicationOutcome = { publication: GitHubBranchPublicationStatus } & (
  { ok: true } | { ok: false; error: string }
)

interface Publication extends PublishedWorkItem {
  outcome: Promise<PublicationOutcome>
  startedAt: string
}

interface GitHubBranchPublicationOptions {
  workspace: GitHubWorkspace
  autoPublishEnabled: () => boolean
  /** Runs when the publication state of a branch may have changed. */
  changed: () => void
  /** Runs when a push starts or ends. */
  activeWorkChanged: () => void
}

/** Publishes the branch of a Work Item without a pull request and reports its state. */
export class GitHubBranchPublication {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly projects: ProjectService
  private readonly workspace: GitHubWorkspace
  private readonly autoPublishEnabled: () => boolean
  private readonly changed: () => void
  private readonly activeWorkChanged: () => void
  private readonly operations = new Map<string, Publication>()
  private readonly failures = new Map<string, string>()
  private readonly saved: SavedState

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    projects: ProjectService,
    persistence: PersistenceService,
    { workspace, autoPublishEnabled, changed, activeWorkChanged }: GitHubBranchPublicationOptions
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.projects = projects
    this.workspace = workspace
    this.autoPublishEnabled = autoPublishEnabled
    this.changed = changed
    this.activeWorkChanged = activeWorkChanged
    this.saved = new SavedState(persistence)
  }

  async reply(request: PublishedWorkItem): Promise<GitHubReply<'branchStatus'>> {
    return { ok: true, publication: await this.status(request) }
  }

  /** Publishes the starting commit of the branch, once for all concurrent callers. */
  publish(request: PublishedWorkItem): Promise<PublicationOutcome> {
    const key = this.key(request)
    const running = this.operations.get(key)
    if (running) return running.outcome
    const outcome = trackWorkItemOperation(request.workItemId, () => this.push(request)).finally(
      () => {
        this.operations.delete(key)
        this.activeWorkChanged()
        this.changed()
      }
    )
    const { projectId, workItemId } = request
    const startedAt = new Date().toISOString()
    this.operations.set(key, { projectId, workItemId, outcome, startedAt })
    this.activeWorkChanged()
    return outcome
  }

  activeWork(): ActiveWork[] {
    return [...this.operations].map(([key, { projectId, workItemId, startedAt }]) => ({
      id: `push:${key}`,
      activity: 'pushing',
      usesRunPlace: false,
      waiting: false,
      projectId,
      workItemId,
      ideaId: null,
      conversationId: null,
      providerId: null,
      sessionId: null,
      startedAt
    }))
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

  private key(request: PublishedWorkItem): string {
    return `${request.projectId}/${request.workItemId}`
  }

  private async local(request: PublishedWorkItem): Promise<LocalBranch | null> {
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

  private async status(
    request: PublishedWorkItem,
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

  private async push(request: PublishedWorkItem): Promise<PublicationOutcome> {
    const key = this.key(request)
    this.client.forget()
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
        local.workspace.baseCommit,
        remote.binding.pushTimeoutMinutes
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
