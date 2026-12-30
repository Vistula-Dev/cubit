import { randomUUID } from 'node:crypto'
import { lstat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mapConcurrently } from '../mapConcurrently.ts'
import { git } from './git.ts'
import { WorkspaceGitError } from './WorkspaceGitError.ts'

const maxBuffer = 10_000_000
/** Limits for the content of new files, each of which takes a Git process to show. */
const newFileLimits = { bytes: 1_000_000, totalBytes: 5_000_000, files: 200, concurrency: 6 }

export interface WorkspaceChanges {
  changedFiles: string[]
  committedDiff: string
  workingTreeDiff: string
}

/** Runs Git commands with an empty index of their own, so that the user's index stays as it is. */
export async function withTemporaryIndex<Result>(
  run: (options: { env: NodeJS.ProcessEnv }) => Promise<Result>
): Promise<Result> {
  const index = join(tmpdir(), `cubit-index-${randomUUID()}`)
  try {
    return await run({ env: { ...process.env, GIT_INDEX_FILE: index } })
  } finally {
    await rm(index, { force: true })
  }
}

/** Writes the working tree, including untracked files, to a Git tree without touching the index. */
export async function snapshotTree(cwd: string): Promise<string> {
  try {
    return await withTemporaryIndex(async (options) => {
      await git(cwd, ['read-tree', 'HEAD'], options)
      await git(cwd, ['add', '-A', '--', '.'], options)
      return (await git(cwd, ['write-tree'], options)).trim()
    })
  } catch (error) {
    throw new WorkspaceGitError('prepare the Work Item Workspace', error)
  }
}

/** The changes made to the working tree since a snapshot. */
export async function changesSince(cwd: string, tree: string): Promise<string> {
  return git(cwd, ['diff', '--no-ext-diff', tree, await snapshotTree(cwd)], { maxBuffer })
}

/** Files that differ between `HEAD` and a tree snapshot, including untracked files. */
export async function filesInTreeDiff(cwd: string, tree: string): Promise<string[]> {
  try {
    const output = await git(cwd, ['diff', '--name-only', '-z', 'HEAD', tree])
    return output.split('\0').filter(Boolean)
  } catch (error) {
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

export async function repositoryStatus(cwd: string): Promise<string[]> {
  try {
    return (await git(cwd, ['status', '--short']))
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean)
  } catch (error) {
    throw new WorkspaceGitError('inspect repository status', error)
  }
}

export async function repositoryChanges(
  cwd: string,
  baseCommit: string
): Promise<WorkspaceChanges> {
  try {
    const [changed, untracked, committedDiff, unstagedDiff, stagedDiff] = await Promise.all([
      git(cwd, ['diff', '--name-only', '-z', baseCommit]),
      git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']),
      git(cwd, ['diff', '--no-ext-diff', `${baseCommit}..HEAD`], { maxBuffer }),
      git(cwd, ['diff', '--no-ext-diff'], { maxBuffer }),
      git(cwd, ['diff', '--no-ext-diff', '--cached', 'HEAD'], { maxBuffer })
    ])
    const untrackedFiles = untracked.split('\0').filter(Boolean)
    const untrackedDiffs = await newFileDiffs(cwd, untrackedFiles)
    return {
      changedFiles: [...new Set([...changed.split('\0').filter(Boolean), ...untrackedFiles])],
      committedDiff,
      workingTreeDiff: [stagedDiff, unstagedDiff, ...untrackedDiffs].filter(Boolean).join('\n')
    }
  } catch (error) {
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

export async function hasUncommittedChanges(cwd: string): Promise<boolean> {
  try {
    // Polled while an agent works here, so it must not take the index lock from the agent's own Git.
    return (
      (await git(cwd, [
        '--no-optional-locks',
        'status',
        '--porcelain=v1',
        '--untracked-files=normal',
        // A commit cannot include new files inside a submodule.
        '--ignore-submodules=untracked'
      ])) !== ''
    )
  } catch (error) {
    throw new WorkspaceGitError('inspect repository status', error)
  }
}

/** The diffs of new files. Those beyond the limits are named without their content. */
async function newFileDiffs(cwd: string, files: string[]): Promise<string[]> {
  const sizes = await mapConcurrently(files, newFileLimits.concurrency, (file) =>
    lstat(join(cwd, file)).then(
      ({ size }) => size,
      // Git reports what is wrong with a file that cannot be read.
      () => 0
    )
  )
  let shown = 0
  let total = 0
  const included = sizes.map((size) => {
    if (
      shown === newFileLimits.files ||
      size > newFileLimits.bytes ||
      total + size > newFileLimits.totalBytes
    )
      return false
    shown++
    total += size
    return true
  })
  return mapConcurrently([...files.keys()], newFileLimits.concurrency, async (index) =>
    included[index]
      ? newFileDiff(cwd, files[index])
      : `diff --git a/${files[index]} b/${files[index]}\nnew file: ${files[index]} (${sizes[index]} bytes, content not shown)\n`
  )
}

async function newFileDiff(cwd: string, file: string): Promise<string> {
  try {
    return await git(cwd, ['diff', '--no-index', '--no-ext-diff', '--', '/dev/null', file], {
      maxBuffer
    })
  } catch (error) {
    // Exit code 1 only means that the files differ.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 1 &&
      'stdout' in error &&
      typeof error.stdout === 'string'
    )
      return error.stdout
    throw error
  }
}
