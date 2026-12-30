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
  localBranches
} from '../repository/git.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import type { SavedState } from '../persistence/SavedState.ts'

interface BranchRequest {
  branch: string
  cwd: string
  readOnly: boolean
  /** The user agreed to change a branch that does not belong to this Work Item. */
  confirmed: boolean
  item: WorkItemData | undefined
}

interface TurnDirectory {
  cwd: string
  /** Removes the directory if it was only created for this Turn. */
  discard: () => Promise<void>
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

/**
 * Makes a branch available to a Turn. A Turn that writes switches the checkout, while a read-only
 * Turn gets a temporary worktree and leaves the checkout alone.
 */
export async function enterBranch(
  store: SavedState,
  { branch, cwd, readOnly, confirmed, item }: BranchRequest
): Promise<TurnDirectory> {
  const previous = await currentBranch(cwd)
  // The current branch may be unborn in a repository without commits, so only others are verified.
  if (branch === previous) return { cwd, discard: async () => {} }
  await gitStep('find the branch', cwd, ['show-ref', '--verify', `refs/heads/${branch}`])
  if (readOnly) return checkOutTemporarily(cwd, branch)
  const owned = await isOwned(cwd, branch, item?.workspace?.branch ?? previous, item)
  if (!owned && !confirmed)
    throw new UserFacingError('Switching to an unowned branch requires confirmation.')
  await gitStep('switch to the branch', cwd, ['switch', branch])
  if (!owned && item?.workspace)
    try {
      await store.updateItem(item.id, (current) =>
        current.workspace
          ? {
              ...current,
              workspace: {
                ...current.workspace,
                approvedBranches: [
                  ...new Set([...(current.workspace.approvedBranches ?? []), branch])
                ]
              }
            }
          : current
      )
    } catch (error) {
      await git(cwd, ['switch', previous]).catch(reportUnexpectedError)
      throw error
    }
  return { cwd, discard: async () => {} }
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
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-branch-'))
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
