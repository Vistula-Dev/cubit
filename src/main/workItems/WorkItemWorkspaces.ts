import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { WorkItemData, WorkItemWorkspace } from '../../shared/projects.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  getCompletedWorkItemCommit
} from '../../shared/workItems/workItemTimeline.ts'
import { errorCode } from '../errorCode.ts'
import { ExpiringCache } from '../ExpiringCache.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import { SavedState } from '../persistence/SavedState.ts'
import { discoverProjectStandards, resolveStandardFile } from '../projects/projectStandards.ts'
import { projectDelivery } from '../projects/projectDelivery.ts'
import { currentBranch, descendsFrom, git, headCommit, localBranches } from '../repository/git.ts'
import { updateFromUpstream } from '../repository/updateFromUpstream.ts'
import { hasUncommittedChanges } from '../repository/workspaceChanges.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
import {
  buildBranchNamePrompt,
  createWorkspaceBranch,
  fallbackBranchName,
  parseGeneratedBranchName,
  type BranchNameGenerator
} from './branchName.ts'
import {
  assertCodeDependencyBase,
  type CodeDependencyEvidence,
  type CodeDependencyEvidenceProvider
} from './codeDependencyReadiness.ts'

export interface WorkspaceHooks {
  workspaceCreated: (workItemId: string) => void
  prepareLinkedTasks: (workItemId: string) => Promise<void>
  codeDependencyEvidence: CodeDependencyEvidenceProvider
}

async function sharedGitDirectory(cwd: string): Promise<string> {
  return realpath(resolve(cwd, (await git(cwd, ['rev-parse', '--git-common-dir'])).trim()))
}

/** Where the Workspace with this branch belongs in the data folder. */
export function workspaceFolder(
  persistence: PersistenceService,
  workItemId: string,
  branch: string
): string {
  return persistence.workspaceDirectory(workItemId, branch.split('/').at(-1)!)
}

function mismatchedWorkspace(): UserFacingError {
  return new UserFacingError('Work Item Workspace no longer matches its recorded branch and base.')
}

/** The Git Worktrees in which Work Items are implemented and reviewed. */
export class WorkItemWorkspaces {
  private readonly persistence: PersistenceService
  private readonly store: SavedState
  private readonly projectDirectory: (projectId: string) => Promise<string>
  private readonly hooks: () => WorkspaceHooks
  /** Delivery evidence that let a Work Item go on, which rapid follow-up Turns share. */
  private readonly evidence = new ExpiringCache<CodeDependencyEvidence>(30_000)
  /** Work Items that start together share one update of their Project repository. */
  private readonly updates = new Map<string, Promise<void>>()

  constructor(
    persistence: PersistenceService,
    projectDirectory: (projectId: string) => Promise<string>,
    hooks: () => WorkspaceHooks
  ) {
    this.persistence = persistence
    this.store = new SavedState(persistence)
    this.projectDirectory = projectDirectory
    this.hooks = hooks
  }

  /**
   * Brings linked tasks up to date and, once the Work Item has a Workspace, refuses if a code
   * prerequisite is missing from it. `prepare` checks them when it creates the Workspace.
   */
  async prepareForExecution(workItemId: string): Promise<void> {
    await this.hooks().prepareLinkedTasks(workItemId)
    const item = await this.store.item(workItemId)
    if (item.workspace && item.executionInput?.blockerWorkItemIds.length)
      await this.assertCodeDependencies(
        item,
        await this.directory(workItemId),
        item.workspace.baseCommit,
        false
      )
  }

  /** The directory of an existing Workspace, once it is known to be the recorded one. */
  async directory(workItemId: string): Promise<string> {
    const path = await this.locate(workItemId)
    const { workspace } = await this.store.item(workItemId)
    if (!workspace || !(await this.matchesRecord(path, workspace))) throw mismatchedWorkspace()
    return path
  }

  /** The directory of an existing Workspace, whatever it has checked out. */
  async locate(workItemId: string): Promise<string> {
    const { workspace, projectId } = await this.store.item(workItemId)
    if (!workspace) throw new UserFacingError('Create a Work Item Workspace before execution.')
    const main = await this.projectDirectory(projectId)
    let path: string
    try {
      path = await realpath(workspaceFolder(this.persistence, workItemId, workspace.branch))
      const topLevel = await git(path, ['rev-parse', '--show-toplevel'])
      if ((await realpath(topLevel.trim())) !== path) throw new Error('Not a Worktree root.')
    } catch (cause) {
      throw new UserFacingError(
        errorCode(cause) === 'ENOENT'
          ? 'Work Item Workspace is unavailable. Its folder was moved, renamed or deleted.'
          : 'Work Item Workspace is unavailable.',
        { cause }
      )
    }
    const [worktreeGit, mainGit] = await Promise.all([
      sharedGitDirectory(path),
      sharedGitDirectory(main)
    ])
    if (worktreeGit !== mainGit) throw mismatchedWorkspace()
    return path
  }

  /** The directory of the Workspace, which is created on first use. */
  async prepare(workItemId: string, generate?: BranchNameGenerator): Promise<string> {
    const item = await this.store.item(workItemId)
    if (item.workspace) return this.directory(workItemId)
    const cwd = await this.projectDirectory(item.projectId)
    await this.updateRepository(cwd)
    // The update can take long enough for the Work Item to be removed.
    await this.store.item(workItemId)

    const baseCommit = await headCommit(cwd).catch((error) => {
      throw new WorkspaceGitError('find the starting commit', error)
    })
    await this.assertCodeDependencies(item, cwd, baseCommit, true)
    const sourceBranch = (await currentBranch(cwd)) || undefined
    const branches = await localBranches(cwd)
    const fallback = fallbackBranchName(item.name)
    let name = fallback
    if (generate) {
      const project = await this.store.project(item.projectId)
      try {
        const result = await generate({
          projectId: item.projectId,
          cwd,
          prompt: buildBranchNamePrompt(item.name, project.branchInstructions)
        })
        name =
          (await parseGeneratedBranchName(result, project.branchInstructions, async (file) => {
            const allowedFiles = new Set([
              ...(project.standardsFiles ?? []),
              ...(await discoverProjectStandards(cwd))
            ])
            if (!allowedFiles.has(file)) return null
            return readFile(await resolveStandardFile(cwd, file), 'utf8')
          })) ?? fallback
      } catch {
        // Naming must not prevent implementation when the model is unavailable.
      }
    }
    if (
      !(await git(cwd, ['check-ref-format', '--branch', name]).then(
        () => true,
        () => false
      ))
    )
      name = fallback
    const { branch, path } = await createWorkspaceBranch(
      name,
      branches,
      (branch) => workspaceFolder(this.persistence, workItemId, branch),
      async (branch, path) => {
        await mkdir(dirname(path), { recursive: true })
        await git(cwd, ['worktree', 'add', '-b', branch, path, baseCommit])
      }
    )
    try {
      await this.record(workItemId, path, { baseCommit, sourceBranch, branch })
    } catch (cause) {
      throw new UserFacingError(
        `Workspace was created but could not be recorded: ${userMessage(cause, 'The state could not be saved.')}`,
        { cause }
      )
    }
    this.hooks().workspaceCreated(workItemId)
    return this.directory(workItemId)
  }

  private updateRepository(cwd: string): Promise<void> {
    const current = this.updates.get(cwd)
    if (current) return current
    const update = this.updateCleanRepository(cwd).finally(() => this.updates.delete(cwd))
    this.updates.set(cwd, update)
    return update
  }

  private async updateCleanRepository(cwd: string): Promise<void> {
    if (await hasUncommittedChanges(cwd))
      throw new UserFacingError(
        'The Project repository has uncommitted changes. Commit or discard them before starting an Implementation Run.'
      )
    await updateFromUpstream(cwd)
  }

  private async matchesRecord(path: string, workspace: WorkItemWorkspace): Promise<boolean> {
    const branch = await currentBranch(path)
    if (!branch) return false
    return (
      branch === workspace.branch ||
      workspace.approvedBranches?.includes(branch) ||
      descendsFrom(path, workspace.baseCommit, 'HEAD')
    )
  }

  private async record(
    workItemId: string,
    path: string,
    workspace: WorkItemWorkspace
  ): Promise<void> {
    const { branch, baseCommit } = workspace
    await this.store.update((state) => {
      if (!state.workItems.some(({ id }) => id === workItemId))
        throw new UserFacingError('Work Item was removed during Workspace creation.')
      const entry = createWorkItemTimelineEntry({
        type: 'git_worktree_created',
        description: 'Git Worktree created.',
        payload: { repositoryPath: path, branch, baseCommit }
      })
      return {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === workItemId
            ? { ...item, workspace, timeline: [...item.timeline, entry] }
            : item
        )
      }
    })
  }

  private async assertCodeDependencies(
    item: WorkItemData,
    cwd: string,
    baseCommit: string,
    requireCurrentTarget: boolean
  ): Promise<void> {
    const blockerIds = item.executionInput?.blockerWorkItemIds ?? []
    if (!blockerIds.length) return
    const { workItems } = await this.store.state()
    const blockers = workItems.filter(
      ({ id, projectId }) =>
        blockerIds.includes(id) && id !== item.id && projectId === item.projectId
    )
    if (blockers.length !== new Set(blockerIds).size)
      throw new UserFacingError(
        'A code prerequisite is missing or belongs to another Project. Review the breakdown.'
      )
    const delivery = projectDelivery(await this.store.project(item.projectId))
    if (delivery === 'github') {
      const key = JSON.stringify([item.projectId, blockerIds])
      if (requireCurrentTarget) this.evidence.delete(key)
      const evidence = await this.evidence.get(key, () =>
        this.hooks().codeDependencyEvidence(item.projectId, blockerIds)
      )
      try {
        await assertCodeDependencyBase(cwd, baseCommit, blockerIds, evidence, requireCurrentTarget)
      } catch (error) {
        // The user may deliver what is missing and retry at once.
        this.evidence.delete(key)
        throw error
      }
      return
    }
    if (!(await descendsFrom(cwd, baseCommit, 'HEAD')))
      throw new UserFacingError(
        'The Work Item Workspace no longer contains its recorded base commit.'
      )
    for (const blocker of blockers) await this.assertDeliveredLocally(blocker, cwd, baseCommit)
  }

  private async assertDeliveredLocally(
    blocker: WorkItemData,
    cwd: string,
    baseCommit: string
  ): Promise<void> {
    if (getWorkItemLifecycle(blocker.timeline, blocker.implementationRuns) !== 'completed')
      throw new UserFacingError(
        'A code prerequisite is not completed. Complete it before implementation.'
      )
    const commit = getCompletedWorkItemCommit(blocker.timeline)
    if (!commit)
      throw new UserFacingError(
        'A code prerequisite has no recorded delivery commit. Complete its Review locally or connect GitHub in Project settings.'
      )
    if (!(await descendsFrom(cwd, commit, baseCommit)))
      throw new UserFacingError(
        "The committed base does not contain a prerequisite's recorded commit. Merge or update the Project repository, then retry."
      )
  }
}
