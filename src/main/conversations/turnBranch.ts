import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConversationGitContext } from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import {
  branchesContaining,
  currentBranch,
  descendsFrom,
  git,
  gitErrorOutput,
  headCommit,
  localBranches
} from '../repository/git.ts'
import { snapshotTree } from '../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
import { reportUnexpectedError } from '../UserFacingError.ts'
import type { SavedState } from '../persistence/SavedState.ts'
import type { CheckoutUse } from './CheckoutGuard.ts'
import { SendRefusedError } from './SendRefusedError.ts'

/** Names the worktrees made for one read-only Turn in the temporary folder. */
export const temporaryWorktreePrefix = 'cubit-branch-'

interface BranchRequest {
  cwd: string
  /** The branch to work on, or none to stay on the one that is checked out. */
  branch: string | undefined
  /** The branch that the user saw checked out, empty for none. Unknown for an automatic Turn. */
  seenBranch: string | undefined
  /** The user agreed to change a branch that does not belong to the current work. */
  confirmed: boolean
  item: WorkItemData | undefined
  /** Whether the Turn may only run on the branch of its Work Item. */
  workItemBranchOnly?: boolean
}

interface TurnDirectory {
  cwd: string
  /** Removes the directory if it was only created for this Turn. */
  discard: () => Promise<void>
}

interface EnteredBranch {
  /** Checks out what was there before, for a Turn that did not start. */
  leave: () => Promise<void>
}

/** Lists the branches a Turn can use and which of them belong to the current work. */
export async function describeBranches(
  cwd: string,
  item: WorkItemData | undefined
): Promise<ConversationGitContext> {
  const branch = await currentBranch(cwd)
  const primaryBranch = item?.workspace?.branch ?? branch
  const [names, owned] = await Promise.all([
    localBranches(cwd),
    branchesContaining(cwd, ownedBase(primaryBranch, item))
  ])
  return {
    worktree: cwd,
    worktreeLabel: item?.workspace ? item.name : 'Current checkout',
    currentBranch: branch,
    primaryBranch,
    branches: names.map((name) => ({
      name,
      owned: name === primaryBranch || owned.includes(name)
    }))
  }
}

/** Finds a directory for a Turn that only reads a branch. The checkout stays as it is. */
export async function readBranch(cwd: string, branch: string | undefined): Promise<TurnDirectory> {
  if (branch === undefined || branch === (await currentBranch(cwd)))
    return { cwd, discard: async () => {} }
  await requireBranch(cwd, branch)
  return checkOutTemporarily(cwd, branch)
}

/**
 * Switches the checkout to the branch of a Turn that writes. `check` runs before that, so anything
 * it refuses leaves the checkout alone. So does a checkout that is not on the branch the user saw.
 */
export async function enterBranch(
  store: SavedState,
  { cwd, branch, seenBranch, confirmed, item, workItemBranchOnly = false }: BranchRequest,
  check: (switching: boolean) => Promise<void>
): Promise<EnteredBranch> {
  const previous = await currentBranch(cwd)
  const confirmMoved = async (currentBranch: string): Promise<SendRefusedError> =>
    new SendRefusedError({
      kind: 'confirmBranch',
      moved: true,
      currentBranch,
      branch: branch ?? null,
      canContinue: !workItemBranchOnly && (await canWorkOn(cwd, currentBranch, item))
    })
  if (seenBranch !== undefined && seenBranch !== previous && branch !== previous)
    throw await confirmMoved(previous)
  // The current branch may be unborn in a repository without commits, so only others are verified.
  const switching = branch !== undefined && branch !== previous
  if (switching) await requireBranch(cwd, branch)
  const owned =
    !switching || (await isOwned(cwd, branch, item?.workspace?.branch ?? previous, item))
  if (!owned && !confirmed)
    throw new SendRefusedError({
      kind: 'confirmBranch',
      moved: false,
      currentBranch: previous,
      branch,
      canContinue: false
    })
  await check(switching)
  const current = await currentBranch(cwd)
  if (current !== previous && current !== branch) throw await confirmMoved(current)
  if (!switching || current === branch) return { leave: async () => {} }

  const origin = previous ? [previous] : ['--detach', await headCommit(cwd)]
  const leave = async (): Promise<void> => {
    await switchTo(cwd, origin)
  }
  await switchTo(cwd, [branch]).catch((error) => {
    const files = filesInTheWay(error)
    throw files
      ? new SendRefusedError({ kind: 'localChanges', branch, files }, error)
      : new WorkspaceGitError('switch to the branch', error)
  })
  if (!owned && item?.workspace)
    try {
      await approveBranch(store, item.id, branch)
    } catch (error) {
      await leave().catch(reportUnexpectedError)
      throw error
    }
  return { leave }
}

/**
 * Starts a Turn on its branch. If it does not start, the checkout goes back to what it was on,
 * unless the agent already changed files or another Turn uses the checkout by then.
 */
export async function startOnBranch(
  store: SavedState,
  request: BranchRequest,
  { assertCanSwitch }: CheckoutUse,
  check: (switching: boolean) => Promise<void>,
  start: (before: string) => Promise<void>
): Promise<void> {
  const { cwd } = request
  const { leave } = await enterBranch(store, request, async (switching) => {
    await check(switching)
    if (switching) assertCanSwitch()
  })
  let before: string | undefined
  try {
    before = await snapshotTree(cwd)
    await start(before)
  } catch (error) {
    if (before === undefined || before === (await snapshotTree(cwd).catch(() => null)))
      try {
        assertCanSwitch()
        await leave()
      } catch (cause) {
        if (!(cause instanceof SendRefusedError)) reportUnexpectedError(cause)
      }
    throw error
  }
}

/** Whether a Turn can stay on what is checked out. A Work Item needs a branch with its base. */
async function canWorkOn(
  cwd: string,
  branch: string,
  item: WorkItemData | undefined
): Promise<boolean> {
  const workspace = item?.workspace
  if (!workspace) return true
  if (!branch) return false
  return (
    !!workspace.approvedBranches?.includes(branch) || isOwned(cwd, branch, workspace.branch, item)
  )
}

/** Never overwrites a file that Git ignores, which `git switch` does by default. */
async function switchTo(cwd: string, target: string[]): Promise<void> {
  await git(cwd, ['switch', '--no-guess', '--no-overwrite-ignore', ...target], {
    // The refusal is only read in English.
    env: { ...process.env, LC_ALL: 'C' }
  })
}

/** The local files that kept Git from switching, or null if it failed for another reason. */
function filesInTheWay(error: unknown): string[] | null {
  const output = gitErrorOutput(error)
  if (!output || !/would be overwritten by|would lose untracked files/.test(output)) return null
  return output.split(/\r?\n/).flatMap((line) => (line.startsWith('\t') ? [line.slice(1)] : []))
}

async function approveBranch(store: SavedState, itemId: string, branch: string): Promise<void> {
  await store.updateItem(itemId, (current) =>
    current.workspace
      ? {
          ...current,
          workspace: {
            ...current.workspace,
            approvedBranches: [...new Set([...(current.workspace.approvedBranches ?? []), branch])]
          }
        }
      : current
  )
}

async function requireBranch(cwd: string, branch: string): Promise<void> {
  await gitStep('find the branch', cwd, ['show-ref', '--verify', `refs/heads/${branch}`])
}

async function gitStep(operation: string, cwd: string, args: string[]): Promise<void> {
  await git(cwd, args).catch((error) => {
    throw new WorkspaceGitError(operation, error)
  })
}

async function isOwned(
  cwd: string,
  branch: string,
  primaryBranch: string,
  item: WorkItemData | undefined
): Promise<boolean> {
  return branch === primaryBranch || descendsFrom(cwd, ownedBase(primaryBranch, item), branch)
}

/** What a branch has to contain to belong to the current work. */
function ownedBase(primaryBranch: string, item: WorkItemData | undefined): string {
  return item?.workspace?.baseCommit ?? primaryBranch
}

async function checkOutTemporarily(repository: string, branch: string): Promise<TurnDirectory> {
  const cwd = await mkdtemp(join(tmpdir(), temporaryWorktreePrefix))
  // Git only creates a worktree in a directory that does not exist.
  await rm(cwd, { recursive: true })
  await gitStep('check out the branch', repository, ['worktree', 'add', '--detach', cwd, branch])
  return {
    cwd,
    discard: async () => {
      await git(repository, ['worktree', 'remove', '--force', cwd])
    }
  }
}
