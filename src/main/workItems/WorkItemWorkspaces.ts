import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { WorkItemData, WorkItemWorkspace } from '../../shared/projects.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  getCompletedWorkItemCommit
} from '../../shared/workItems/workItemTimeline.ts'
import { ExpiringCache } from '../ExpiringCache.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import { SavedState } from '../persistence/SavedState.ts'
import { discoverProjectStandards, resolveStandardFile } from '../projects/projectStandards.ts'
import {
  currentBranch,
  descendsFrom,
  git,
  gitHubRemotes,
  headCommit,
  localBranches
} from '../repository/git.ts'
import { updateFromUpstream } from '../repository/updateFromUpstream.ts'
import { hasUncommittedChanges } from '../repository/workspaceChanges.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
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

export function normalizeBranchName(value: string, allowDigits = false): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(allowDigits ? /$^/ : /[0-9]+/g, '-')
    .split('/')
    .map((part) => part.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('/')
}

export type BranchNameGenerator = (request: {
  projectId: string
  cwd: string
  prompt: string
}) => Promise<string>

/** Verifies the cited instructions before retaining digits in a model-proposed name. */
export async function generatedBranchName(
  response: string,
  projectInstructions: string,
  readRepositoryInstruction: (path: string) => Promise<string | null>
): Promise<string | null> {
  try {
    const result: unknown = JSON.parse(response)
    if (!result || typeof result !== 'object') return null
    const { branch, digitRequirement } = result as Record<string, unknown>
    if (
      typeof branch !== 'string' ||
      !branch.trim() ||
      /[^\p{L}\p{M}0-9\x2f-]/u.test(branch.trim())
    )
      return null
    let allowDigits = false
    if (/[0-9]/.test(branch) && digitRequirement && typeof digitRequirement === 'object') {
      const { quote, file } = digitRequirement as Record<string, unknown>
      if (
        typeof quote === 'string' &&
        quote.trim() &&
        /\b(?:must|required?|requires?|include|contain|prefix)\b/i.test(quote) &&
        /[0-9]|\b(?:digits?|numbers?|numeric|issue|ticket)\b/i.test(quote) &&
        !/\b(?:no|not|never|avoid|without|optional)\b/i.test(quote)
      ) {
        const source = projectInstructions.trim()
          ? projectInstructions
          : typeof file === 'string'
            ? await readRepositoryInstruction(file)
            : null
        allowDigits = Boolean(source?.includes(quote))
      }
    }
    return normalizeBranchName(branch, allowDigits) || null
  } catch {
    return null
  }
}

export function shortenBranchName(name: string): string | null {
  const shortened = name.replace(/-[^-\x2f]+$/, '')
  return shortened === name ? null : shortened
}

/** Retries only length failures and only by dropping complete trailing words. */
export async function createWorkspaceBranch(
  initialName: string,
  branches: string[],
  location: (branch: string) => string,
  add: (branch: string, path: string) => Promise<void>
): Promise<{ branch: string; path: string }> {
  let name = initialName
  while (true) {
    let branch = name
    for (let suffix = 2; branches.includes(branch); suffix++) branch = `${name}-${suffix}`
    const path = location(branch)
    try {
      await add(branch, path)
      return { branch, path }
    } catch (error) {
      const details = error instanceof Error ? error.message : ''
      const shortened = shortenBranchName(name)
      if (!/file name too long|filename too long|name too long/i.test(details) || !shortened)
        throw new WorkspaceGitError('create the Workspace', error)
      name = shortened
    }
  }
}

async function sharedGitDirectory(cwd: string): Promise<string> {
  return realpath(resolve(cwd, (await git(cwd, ['rev-parse', '--git-common-dir'])).trim()))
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
    const { workspace, projectId } = await this.store.item(workItemId)
    if (!workspace) throw new UserFacingError('Create a Work Item Workspace before execution.')
    const main = await this.projectDirectory(projectId)
    let path: string
    try {
      path = await realpath(this.location(workItemId, workspace.branch))
      const topLevel = await git(path, ['rev-parse', '--show-toplevel'])
      if ((await realpath(topLevel.trim())) !== path) throw new Error('Not a Worktree root.')
    } catch (cause) {
      throw new UserFacingError('Work Item Workspace is unavailable.', { cause })
    }
    if (!(await this.matchesRecord(path, main, workspace)))
      throw new UserFacingError(
        'Work Item Workspace no longer matches its recorded branch and base.'
      )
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
    const fallback = `cubit/${normalizeBranchName(item.name).replaceAll('/', '-') || 'implementation'}`
    let name = fallback
    if (generate) {
      const project = await this.store.project(item.projectId)
      try {
        const result = await generate({
          projectId: item.projectId,
          cwd,
          prompt: `Propose a concise Git branch name related to the Work Item title. Read repository branch naming instructions, including applicable AGENTS.md and CONTRIBUTING files. A nonempty Project override takes priority over repository format instructions. Use the cubit/ namespace when consistent with the applicable instructions. Use lowercase Latin letters and hyphens, ignoring non-Latin characters; slash may separate namespace components. Use digits only if the applicable instructions require them. Return only JSON: {"branch":"name", "digitRequirement":null} when digits are not required, or {"branch":"name", "digitRequirement":{"quote":"exact excerpt requiring digits", "file":"repository-relative instruction file"}} when they are required. For a Project override, quote it exactly and omit file. Do not change files or interact with remotes.\n\nProject branch instructions:\n${project.branchInstructions || '(none)'}\n\nWork Item title:\n${item.name}`
        })
        name =
          (await generatedBranchName(result, project.branchInstructions, async (file) => {
            if (!(await discoverProjectStandards(cwd)).includes(file)) return null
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
      (branch) => this.location(workItemId, branch),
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

  private location(workItemId: string, branch: string): string {
    return this.persistence.workspaceDirectory(workItemId, branch.split('/').at(-1)!)
  }

  private async matchesRecord(
    path: string,
    main: string,
    workspace: WorkItemWorkspace
  ): Promise<boolean> {
    const [worktreeGit, mainGit, branch] = await Promise.all([
      sharedGitDirectory(path),
      sharedGitDirectory(main),
      currentBranch(path)
    ])
    if (!branch || worktreeGit !== mainGit) return false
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
    if ((await gitHubRemotes(cwd)).length) {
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
