import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  DiffScope,
  WorkspaceFileChange,
  WorkspaceFileContent
} from '../../shared/workspaceTools.ts'
import { errorCode } from '../errorCode.ts'
import { mapConcurrently } from '../mapConcurrently.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { git } from './git.ts'

const gitTimeoutMs = 15_000
const listLimits = { timeout: gitTimeoutMs, maxBuffer: 50_000_000 }
/** A longer diff of one file is not shown. */
const contentLimits = { timeout: gitTimeoutMs, maxBuffer: 2_000_000 }
const statConcurrency = 16
/** A commit cannot include new files inside a submodule. */
const submoduleArgument = '--ignore-submodules=untracked'

/** Personal settings cannot change the output, and Git never takes a lock that an agent may need. */
const diffCommand = [
  '--no-optional-locks',
  // `git diff` ignores `--no-optional-locks` when it finds a file whose time is out of date.
  ...['-c', 'diff.autoRefreshIndex=false'],
  ...['-c', 'diff.suppressBlankEmpty=false'],
  ...['-c', 'core.quotePath=false'],
  'diff',
  ...['--no-ext-diff', '--no-textconv', '--no-color', '--no-relative', '--submodule=short'],
  submoduleArgument,
  ...['--src-prefix=a/', '--dst-prefix=b/', '--find-renames', '-O/dev/null']
]

export interface ChangesLocation {
  root: string
  baseCommit: string | undefined
}

interface ChangesSubject extends ChangesLocation {
  scope: DiffScope
}

interface ListedChanges {
  id: string
  files: WorkspaceFileChange[]
}

interface RawChange {
  /** What Git reports about the file, including its content before and after the change. */
  records: string[]
  path: string
  previousPath: string | null
  status: string
  /** The objects with the content before and after the change, as far as Git has them. */
  objects: string[]
  submodule: boolean
}

type LineCounts = Pick<WorkspaceFileChange, 'added' | 'removed'>

const kinds: Record<string, WorkspaceFileChange['kind']> = {
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  U: 'conflicted'
}

function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function scopeArguments({ scope, baseCommit }: ChangesSubject): string[] {
  if (scope === 'staged') return ['--cached']
  if (scope === 'unstaged') return []
  if (!baseCommit)
    throw new UserFacingError(
      'Branch comparison needs a Work Item Workspace with a recorded base commit.'
    )
  return [`${baseCommit}...HEAD`]
}

/** Reads `git diff --raw -z`. A file in a merge conflict can have two records there. */
function parseRawChanges(output: string): RawChange[] {
  const fields = output.split('\0')
  const changes = new Map<string, RawChange>()
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const record = fields[index]
    const [oldMode, newMode, oldObject, newObject, score] = record.slice(1).split(' ')
    const status = score[0]
    const previousPath = status === 'R' ? fields[++index] : null
    const path = fields[index + 1]
    const known = changes.get(path)
    if (known) {
      known.records.push(record)
      continue
    }
    changes.set(path, {
      records: [record],
      path,
      previousPath,
      status,
      objects: [oldObject, newObject].filter((object) => !/^0+$/.test(object)),
      submodule: [oldMode, newMode].includes('160000')
    })
  }
  return [...changes.values()]
}

/** Matches exactly one file. A deleted file can have become a folder, which its path alone matches. */
function filePathspecs(path: string): string[] {
  const escaped = path.replace(/[[*?]/g, '[$&]')
  return [`:(literal)${path}`, `:(exclude,glob)${escaped}/**`]
}

/** Reads `git diff --numstat -z`, which counts no lines for a binary file. */
function parseLineCounts(output: string): Map<string, LineCounts> {
  const fields = output.split('\0')
  const counts = new Map<string, LineCounts>()
  for (let index = 0; index + 1 < fields.length; index++) {
    const [, added, removed, name] = /^(\d+|-)\t(\d+|-)\t([^]*)$/.exec(fields[index]) ?? []
    // The two names of a renamed file follow in fields of their own.
    const path = name || fields[(index += 2)]
    const known = counts.get(path)
    const total = (count: string, before = 0): number | null =>
      count === '-' ? null : before + Number(count)
    counts.set(path, {
      added: total(added, known?.added ?? 0),
      removed: total(removed, known?.removed ?? 0)
    })
  }
  return counts
}

function timedOut(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'killed' in error &&
    error.killed === true &&
    errorCode(error) !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  )
}

/** A read that may take too long without hiding the list. */
async function nullIfTimedOut<Result>(read: Promise<Result>): Promise<Result | null> {
  try {
    return await read
  } catch (error) {
    if (timedOut(error)) return null
    throw error
  }
}

/** Why Git failed, for a person who can check the repository. */
export function gitFailureCause(error: unknown): string {
  if (timedOut(error)) return `Git did not finish within ${gitTimeoutMs / 1000} seconds.`
  const code = errorCode(error)
  if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'Git returned too much data.'
  if (code === 'ENOENT') return 'The workspace folder or Git was not found.'
  const stderr =
    typeof error === 'object' && error !== null && 'stderr' in error ? String(error.stderr) : ''
  const lines = stderr.split(/\r?\n/)
  const line = lines.findLast((text) => /^(fatal|error): /.test(text))
  return line ? line.replace(/^(fatal|error): /, '') : 'Git reported an error.'
}

/** Lists the changed files of a scope and reads their diffs one by one. */
export class ScopedChanges {
  /** The last list of each scope, which stays valid while its cheap description is the same. */
  private readonly listed = new Map<string, { fingerprint: string; files: WorkspaceFileChange[] }>()

  /** Describes the files again if `fresh`, also when nothing seems to have changed. */
  async list(subject: ChangesSubject, fresh: boolean): Promise<ListedChanges> {
    const { root, scope } = subject
    const changes = parseRawChanges(await this.diff(subject, ['--raw', '--no-abbrev', '-z']))
    const ids = await mapConcurrently(changes, statConcurrency, async (change) =>
      sha256([
        change.records,
        change.path,
        change.previousPath,
        await this.worktreeState(subject, change)
      ])
    )
    const fingerprint = sha256(ids)
    const key = JSON.stringify([root, scope])
    let entry = this.listed.get(key)
    if (fresh || entry?.fingerprint !== fingerprint) {
      entry = { fingerprint, files: await this.describe(subject, changes, ids) }
      this.listed.set(key, entry)
    }
    return { id: sha256(entry.files.map(({ id }) => id)), files: entry.files }
  }

  async fileContent(
    subject: ChangesSubject,
    path: string,
    previousPath: string | null
  ): Promise<WorkspaceFileContent> {
    const paths = ['--', ...[path, ...(previousPath ? [previousPath] : [])].flatMap(filePathspecs)]
    // A file in a merge conflict is compared with the version of the checked-out branch.
    const side = subject.scope === 'unstaged' ? ['--ours'] : []
    try {
      const output = await this.diff(subject, [...side, ...paths], contentLimits)
      return { shown: true, text: output.replace(/^\* Unmerged path .*\n/, '') }
    } catch (error) {
      if (errorCode(error) !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error
    }
    const raw = parseRawChanges(await this.diff(subject, ['--raw', '--no-abbrev', '-z', ...paths]))
    const objects = raw.find((change) => change.path === path)?.objects ?? []
    const sizes = await Promise.all([
      ...objects.map(async (object) =>
        Number(await git(subject.root, ['cat-file', '-s', object], listLimits))
      ),
      subject.scope === 'unstaged'
        ? lstat(join(subject.root, path)).then(
            ({ size }) => size,
            () => 0
          )
        : 0
    ])
    // The larger version is the reason why the diff is too long.
    return { shown: false, sizeBytes: Math.max(...sizes) }
  }

  private diff(subject: ChangesSubject, args: string[], limits = listLimits): Promise<string> {
    // Options come before the paths, which `args` may end with.
    return git(subject.root, [...diffCommand, ...scopeArguments(subject), ...args], limits)
  }

  /** Tells versions of a file in the worktree apart, for which Git names no object. */
  private async worktreeState(
    subject: ChangesSubject,
    { path, submodule }: RawChange
  ): Promise<unknown> {
    if (subject.scope !== 'unstaged') return null
    // The folder of a submodule stays the same when a commit is made inside.
    if (submodule) return this.diff(subject, ['--', ...filePathspecs(path)])
    try {
      const { size, mtimeNs, ctimeNs } = await lstat(join(subject.root, path), { bigint: true })
      return [size, mtimeNs, ctimeNs].map(String)
    } catch {
      return null
    }
  }

  private async describe(
    subject: ChangesSubject,
    changes: RawChange[],
    ids: string[]
  ): Promise<WorkspaceFileChange[]> {
    if (!changes.length) return []
    const [counts, edited] = await Promise.all([
      nullIfTimedOut(this.diff(subject, ['--numstat', '-z']).then(parseLineCounts)),
      subject.scope === 'unstaged' ? nullIfTimedOut(this.editedFiles(subject.root)) : null
    ])
    return changes.flatMap(({ path, previousPath, status }, index) => {
      if (edited && !edited.has(path)) return []
      const lines = counts ? (counts.get(path) ?? { added: 0, removed: 0 }) : null
      return {
        id: ids[index],
        path,
        previousPath,
        kind: kinds[status] ?? 'modified',
        added: lines?.added ?? null,
        removed: lines?.removed ?? null
      }
    })
  }

  /**
   * The files whose content differs from the index. Without a refreshed index, `git diff` also lists
   * files that were only touched.
   */
  private async editedFiles(root: string): Promise<Set<string>> {
    const output = await git(
      root,
      [
        ...['--no-optional-locks', 'status', '--porcelain=v1', '-z'],
        ...['--no-renames', '--untracked-files=no', submoduleArgument]
      ],
      listLimits
    )
    return new Set(
      output.split('\0').flatMap((entry) => (entry && entry[1] !== ' ' ? [entry.slice(3)] : []))
    )
  }
}
