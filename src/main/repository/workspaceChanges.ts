import { randomUUID } from 'node:crypto'
import { copyFile, lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ChangedFile } from '../../shared/workItems/changeSet.ts'
import { errorCode } from '../errorCode.ts'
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

export type FileChange = Pick<ChangedFile, 'path' | 'previousPath' | 'kind'>

export interface WorktreeStatus {
  head: string
  /** Null while no branch is checked out. */
  branch: string | null
  /** Files that differ from `HEAD` or the index, including untracked ones. */
  paths: string[]
  untracked: string[]
  /** What Git reported, which differs whenever a file is staged, added or removed. */
  output: string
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

/** Files that differ between a commit or tree and a tree snapshot, including untracked files. */
export async function filesInTreeDiff(cwd: string, tree: string, from = 'HEAD'): Promise<string[]> {
  try {
    const output = await git(cwd, ['diff', '--name-only', '-z', from, tree])
    return output.split('\0').filter(Boolean)
  } catch (error) {
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

/**
 * The files and folders that Git ignores now, but would no longer ignore with the `.gitignore`
 * files of another tree.
 */
export async function ignoredFilesExposedBy(cwd: string, tree: string): Promise<string[]> {
  const ignoreFiles = ':(glob)**/.gitignore'
  const list = (output: string): string[] => output.split('\0').filter(Boolean)
  const current = await snapshotTree(cwd)
  if (!(await git(cwd, ['diff', '--name-only', current, tree, '--', ignoreFiles]))) return []
  const status = ['status', '--porcelain=v1', '-z', '--ignored=matching', '--untracked-files=all']
  const ignored = list(await git(cwd, status, { maxBuffer })).flatMap((entry) =>
    entry.startsWith('!! ') ? [entry.slice(3)] : []
  )
  if (!ignored.length) return []
  // Empty stand-ins beside the other tree's rules let Git itself decide what it would ignore.
  const directory = await mkdtemp(join(tmpdir(), 'cubit-ignored-'))
  try {
    const files = join(directory, 'files')
    await mkdir(files)
    const env = {
      ...process.env,
      GIT_DIR: (await git(cwd, ['rev-parse', '--absolute-git-dir'])).trim(),
      GIT_WORK_TREE: files,
      GIT_INDEX_FILE: join(directory, 'index')
    }
    await git(files, ['read-tree', tree], { env })
    const rules = list(await git(files, ['ls-files', '-z', '--', ignoreFiles], { env }))
    if (rules.length) await git(files, ['checkout-index', '-f', '--', ...rules], { env })
    const standIn = (path: string): string => (path.endsWith('/') ? `${path}.cubit` : path)
    await mapConcurrently(ignored, newFileLimits.concurrency, async (path) => {
      const folder = dirname(standIn(path))
      await mkdir(join(files, folder), { recursive: true })
      await writeFile(join(files, standIn(path)), '', { flag: 'a' })
      // A folder can ignore itself, and its rules stay with it.
      const ownRules = join(folder, '.gitignore')
      if (path.endsWith('/') || path.endsWith('.gitignore'))
        await copyFile(join(cwd, ownRules), join(files, ownRules)).catch((error) => {
          if (errorCode(error) !== 'ENOENT') throw error
        })
    })
    const exposed = new Set(
      list(await git(files, ['ls-files', '-o', '--exclude-standard', '-z'], { env, maxBuffer }))
    )
    return ignored.filter((path) => exposed.has(standIn(path)))
  } catch (error) {
    throw new WorkspaceGitError('compare ignored files', error)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

/** Files that differ between two commits or trees, with renames as one change. */
export async function renamedFilesBetween(
  cwd: string,
  from: string,
  to: string
): Promise<FileChange[]> {
  try {
    const output = await git(cwd, ['diff-tree', '-r', '-z', '-M', '--name-status', from, to], {
      maxBuffer
    })
    const fields = output.split('\0')
    const changes: FileChange[] = []
    for (let index = 0; index + 1 < fields.length; index += 2) {
      const status = fields[index][0]
      if (status === 'R') {
        const [previousPath, path] = fields.slice(index + 1, index + 3)
        changes.push({ path, previousPath, kind: 'renamed' })
        index++
      } else {
        const kind = status === 'A' ? 'added' : status === 'D' ? 'deleted' : 'modified'
        changes.push({ path: fields[index + 1], previousPath: null, kind })
      }
    }
    return changes
  } catch (error) {
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

/**
 * Whether Git returns more than the limit for the changes that acceptance reads. These commands,
 * unlike `git diff`, never refresh the index and so never lock it.
 */
export async function hasOversizedDiff(cwd: string, baseCommit: string): Promise<boolean> {
  try {
    await Promise.all(
      [
        ['diff-tree', '-p', '-M', '--no-ext-diff', baseCommit, 'HEAD'],
        ['diff-index', '-p', '-M', '--no-ext-diff', '--cached', 'HEAD'],
        ['diff-files', '-p', '--no-ext-diff']
      ].map((args) => git(cwd, args, { maxBuffer }))
    )
    return false
  } catch (error) {
    if (errorCode(error) === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return true
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

/** The branch and changed files, read with one command that does not take the index lock. */
export async function worktreeStatus(cwd: string): Promise<WorktreeStatus> {
  try {
    const output = await git(
      cwd,
      [
        '--no-optional-locks',
        'status',
        '--porcelain=v2',
        '--branch',
        '--no-ahead-behind',
        '--no-renames',
        '-z',
        '--untracked-files=all',
        // A commit cannot include new files inside a submodule.
        '--ignore-submodules=untracked'
      ],
      { maxBuffer }
    )
    const status: WorktreeStatus = { head: '', branch: null, paths: [], untracked: [], output }
    for (const record of output.split('\0')) {
      const fields = record.split(' ')
      if (fields[0] === '#') {
        if (fields[1] === 'branch.oid') status.head = fields[2]
        if (fields[1] === 'branch.head' && fields[2] !== '(detached)') status.branch = fields[2]
      } else if (fields[0] === '?') {
        // Git names a repository inside the worktree with a slash at the end.
        const path = record.slice(2).replace(/\/$/, '')
        status.untracked.push(path)
        status.paths.push(path)
      } else if (fields[0] === '1') status.paths.push(fields.slice(8).join(' '))
      else if (fields[0] === 'u') status.paths.push(fields.slice(10).join(' '))
    }
    return status
  } catch (error) {
    throw new WorkspaceGitError('inspect repository status', error)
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

export async function hasUncommittedChanges(
  cwd: string,
  // A commit cannot include new files inside a submodule, but removing the folder loses them.
  ignoredInSubmodules: 'untracked' | 'none' = 'untracked'
): Promise<boolean> {
  try {
    // Polled while an agent works here, so it must not take the index lock from the agent's own Git.
    return (
      (await git(cwd, [
        '--no-optional-locks',
        'status',
        '--porcelain=v1',
        '--untracked-files=normal',
        `--ignore-submodules=${ignoredInSubmodules}`
      ])) !== ''
    )
  } catch (error) {
    throw new WorkspaceGitError('inspect repository status', error)
  }
}

/** Which new files of these sizes stay within the limits for showing their content. */
export function showableNewFiles(sizes: number[]): boolean[] {
  let shown = 0
  let total = 0
  return sizes.map((size) => {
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
  const included = showableNewFiles(sizes)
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
