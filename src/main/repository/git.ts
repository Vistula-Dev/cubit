import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute = promisify(execFile)

/** Runs one Git command and returns its output. */
export async function git(
  cwd: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; maxBuffer?: number } = {}
): Promise<string> {
  return (await execute('git', args, { cwd, windowsHide: true, ...options })).stdout
}

export async function currentBranch(cwd: string): Promise<string> {
  return (await git(cwd, ['branch', '--show-current'])).trim()
}

export async function headCommit(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', 'HEAD'])).trim()
}

export async function localBranches(cwd: string): Promise<string[]> {
  return (await git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']))
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
}

/** Whether a branch contains the base commit or the tip of the base branch. */
export async function branchDescendsFrom(
  cwd: string,
  base: string,
  branch: string
): Promise<boolean> {
  try {
    await git(cwd, ['merge-base', '--is-ancestor', base, branch])
    return true
  } catch {
    return false
  }
}
