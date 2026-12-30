import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { promisify } from 'node:util'
import { errorCode } from '../errorCode.ts'
import { UserFacingError } from '../UserFacingError.ts'

const executeFile = promisify(execFile)

export type GitCommandObserver = (subcommand: string, durationMs: number) => void

let gitObserver: GitCommandObserver | undefined

export function setGitObserver(observer: GitCommandObserver | undefined): void {
  gitObserver = observer
}

function gitSubcommand(args: string[]): string {
  for (let index = 0; index < args.length; index++) {
    const token = args[index]
    if (token === '-c' || token === '-C') {
      index++
      continue
    }
    if (!token.startsWith('-')) return token
  }
  return 'unknown'
}

/** Runs one Git command and returns its output. */
export async function git(
  cwd: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv
    maxBuffer?: number
    timeout?: number
    signal?: AbortSignal
  } = {}
): Promise<string> {
  if (!gitObserver)
    return (await executeFile('git', args, { cwd, windowsHide: true, ...options })).stdout
  const start = performance.now()
  try {
    return (await executeFile('git', args, { cwd, windowsHide: true, ...options })).stdout
  } finally {
    gitObserver(gitSubcommand(args), performance.now() - start)
  }
}

/** Remote commands fail rather than wait for credentials that nobody can type. */
export function remoteOptions(timeout = 120_000): { timeout: number; env: NodeJS.ProcessEnv } {
  return {
    timeout,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
  }
}

export async function currentBranch(cwd: string): Promise<string> {
  return (await git(cwd, ['branch', '--show-current'])).trim()
}

export async function headCommit(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', 'HEAD'])).trim()
}

/** Whether the checked-out branch has a commit. */
export async function hasCommit(cwd: string): Promise<boolean> {
  try {
    await git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'])
    return true
  } catch (error) {
    if (errorCode(error) === 1) return false
    throw error
  }
}

export async function commitMessageOf(cwd: string, commit = 'HEAD'): Promise<string> {
  return (await git(cwd, ['log', '-1', '--format=%B', commit])).trim()
}

/** The tree of a commit, or null if the repository no longer has it. */
export async function treeOf(cwd: string, commit: string): Promise<string | null> {
  try {
    return (await git(cwd, ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`])).trim()
  } catch (error) {
    if (errorCode(error) === 1 || errorCode(error) === 128) return null
    throw error
  }
}

/**
 * Adds a commit with the content of a tree to the checked-out branch. Nothing changes if that would
 * overwrite a file that Git ignores or that was edited since. Commit hooks do not run, because the
 * content was already committed once.
 */
export async function commitTree(cwd: string, tree: string, message: string): Promise<string> {
  const commit = (await git(cwd, ['commit-tree', tree, '-p', 'HEAD', '-m', message])).trim()
  await git(cwd, ['merge', '--ff-only', '--no-overwrite-ignore', commit])
  return commit
}

/** Whether `HEAD` has commits that are not reachable from `since`. */
export async function hasCommitsSince(cwd: string, since: string): Promise<boolean> {
  try {
    const count = (await git(cwd, ['rev-list', '--count', `${since}..HEAD`])).trim()
    return Number(count) > 0
  } catch (error) {
    if (errorCode(error) === 128) return false
    throw error
  }
}

/** Whether the repository checkout has an unfinished merge or rebase. */
export async function isMergeOrRebaseInProgress(cwd: string): Promise<boolean> {
  const gitDir = resolve(cwd, (await git(cwd, ['rev-parse', '--git-dir'])).trim())
  const markers = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply']
  const present = await Promise.all(
    markers.map((marker) =>
      access(join(gitDir, marker)).then(
        () => true,
        () => false
      )
    )
  )
  return present.some(Boolean)
}

/** Combined stdout and stderr produced by a failed Git command, if any. */
export function gitErrorOutput(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const stdout = 'stdout' in error && typeof error.stdout === 'string' ? error.stdout.trim() : ''
  const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr.trim() : ''
  const combined = [stdout, stderr].filter(Boolean).join('\n').trim()
  return combined || undefined
}

export async function localBranches(cwd: string, ...filter: string[]): Promise<string[]> {
  return (await git(cwd, ['for-each-ref', ...filter, '--format=%(refname:short)', 'refs/heads']))
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
}

/** The local branches that contain the base commit or the tip of the base branch. */
export async function branchesContaining(cwd: string, base: string): Promise<string[]> {
  try {
    return await localBranches(cwd, `--contains=${base}`)
  } catch (error) {
    // Git exits with 129 when the base is missing, which no branch contains.
    if (errorCode(error) === 129) return []
    throw error
  }
}

/** Whether a branch or commit contains the base commit or the tip of the base branch. */
export async function descendsFrom(cwd: string, base: string, branch: string): Promise<boolean> {
  try {
    await git(cwd, ['merge-base', '--is-ancestor', base, branch])
    return true
  } catch (error) {
    // Git exits with 1 for "no" and with 128 when a commit is missing, which is not contained either.
    const code = errorCode(error)
    if (code === 1 || code === 128) return false
    throw error
  }
}

export interface GitHubRemote {
  name: string
  owner: string
  repository: string
}

export function parseGitHubRemote(url: string): { owner: string; repository: string } | null {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      url
    )
  if (!match || ['.', '..'].includes(match[1]) || ['.', '..'].includes(match[2])) return null
  return { owner: match[1], repository: match[2] }
}

/** The remotes of a repository that lead to exactly one GitHub repository. */
export async function gitHubRemotes(cwd: string, push = true): Promise<GitHubRemote[]> {
  try {
    const urls = new Map<string, string[]>()
    // Git lists every push URL, but only the one fetch URL that it uses.
    for (const line of (await git(cwd, ['remote', '-v'], { timeout: 20_000 })).split(/\r?\n/)) {
      const [, name, url, use] = /^(.+?)\t(.+) \((fetch|push)\)/.exec(line) ?? []
      if (use === (push ? 'push' : 'fetch')) urls.set(name, [...(urls.get(name) ?? []), url])
    }
    return [...urls].flatMap(([name, [url, ...others]]) => {
      const repository = others.length ? null : parseGitHubRemote(url)
      return repository ? [{ name, ...repository }] : []
    })
  } catch (error) {
    throw new UserFacingError(
      'Git remotes could not be read. Check the repository configuration.',
      {
        cause: error
      }
    )
  }
}
