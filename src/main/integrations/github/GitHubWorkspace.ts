import { randomUUID } from 'node:crypto'
import { DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES } from '../../../shared/integrations/github/contracts.ts'
import type {
  GitHubApproval,
  GitHubCommit,
  GitHubBinding
} from '../../../shared/integrations/github/contracts.ts'
import { errorCode } from '../../errorCode.ts'
import { parseGitNumstat } from './parseGitNumstat.ts'
import { descendsFrom, git, parseGitHubRemote, remoteOptions } from '../../repository/git.ts'
import { GitHubError } from './GitHubError.ts'

class PushTimeoutError extends Error {}

/** What GitHub has of a branch. */
export interface RemoteBranch {
  head: string | null
  /** Whether the branch contains the commit that was asked for. */
  hasCommit: boolean
}

export class GitHubWorkspace {
  async pushTarget(cwd: string, binding: GitHubBinding): Promise<string> {
    const urls = (
      await this.git(cwd, ['remote', 'get-url', '--push', '--all', binding.remote])
    ).split(/\r?\n/)
    const repository = urls.length === 1 ? parseGitHubRemote(urls[0]) : null
    if (
      !repository ||
      repository.owner.toLowerCase() !== binding.owner.toLowerCase() ||
      repository.repository.toLowerCase() !== binding.repository.toLowerCase()
    )
      throw new GitHubError(
        'The GitHub push remote changed. Set up pull requests again before publishing this branch.'
      )
    return urls[0]
  }

  async remoteHead(cwd: string, target: string, branch: string): Promise<string | null> {
    try {
      const output = (
        await git(
          cwd,
          ['ls-remote', '--heads', '--', target, `refs/heads/${branch}`],
          remoteOptions(30_000)
        )
      ).trim()
      if (!output) return null
      const lines = output.split(/\r?\n/)
      const [commit, ref] = lines[0].split(/\s+/)
      if (lines.length !== 1 || ref !== `refs/heads/${branch}` || !/^[0-9a-f]{40,64}$/.test(commit))
        throw new Error('Invalid remote branch response.')
      return commit
    } catch (cause) {
      throw new GitHubError(
        'Could not verify the remote branch. Check Git credentials, repository access, and network, then refresh. Local work is preserved.',
        'failed',
        { cause }
      )
    }
  }

  async remoteBranch(
    cwd: string,
    target: string,
    branch: string,
    commit: string
  ): Promise<RemoteBranch> {
    const head = await this.remoteHead(cwd, target, branch)
    if (!head || head === commit) return { head, hasCommit: head === commit }
    await this.ensureCommit(cwd, target, branch, head)
    return { head, hasCommit: await descendsFrom(cwd, commit, head) }
  }

  /** The latest commit of a remote branch, whose objects are then also available here. */
  async fetchBranch(cwd: string, target: string, branch: string): Promise<string> {
    const head = await this.remoteHead(cwd, target, branch)
    if (!head) throw new GitHubError(`GitHub has no branch ${branch}.`)
    await this.ensureCommit(cwd, target, branch, head)
    return head
  }

  /** The files that conflict when two commits merge. Git merges them outside of any worktree. */
  async conflictingFiles(cwd: string, base: string, head: string): Promise<string[]> {
    try {
      await git(
        cwd,
        ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', base, head],
        {
          timeout: 20_000,
          maxBuffer: 2_000_000
        }
      )
      return []
    } catch (error) {
      // Git exits with 1 for conflicts, and prints the merged tree before their files.
      if (errorCode(error) === 1) {
        const { stdout } = error as { stdout: string }
        return stdout.split('\0').slice(1).filter(Boolean)
      }
      throw new GitHubError(
        'Git could not compare the branches. Git 2.38 or newer is required.',
        'failed',
        {
          cause: error
        }
      )
    }
  }

  private async ensureCommit(
    cwd: string,
    target: string,
    branch: string,
    head: string
  ): Promise<void> {
    const known = await git(cwd, ['cat-file', '-e', `${head}^{commit}`]).then(
      () => true,
      () => false
    )
    if (!known)
      try {
        // Someone else pushed. Only their objects are downloaded; no branch changes.
        await git(
          cwd,
          ['fetch', '--no-tags', '--no-write-fetch-head', '--', target, `refs/heads/${branch}`],
          remoteOptions()
        )
      } catch (cause) {
        throw new GitHubError('Could not read the newer commits of the remote branch.', 'failed', {
          cause
        })
      }
  }

  /** How many commits `commit` adds to `since`. */
  async countCommits(cwd: string, since: string, commit: string): Promise<number> {
    return Number(await this.git(cwd, ['rev-list', '--count', `${since}..${commit}`]))
  }

  async createBranch(
    cwd: string,
    target: string,
    branch: string,
    baseCommit: string,
    timeoutMinutes = DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES
  ): Promise<void> {
    try {
      await this.pushGit(
        cwd,
        [
          'push',
          '--porcelain',
          `--force-with-lease=refs/heads/${branch}:`,
          '--',
          target,
          `${baseCommit}:refs/heads/${branch}`
        ],
        timeoutMinutes
      )
    } catch (cause) {
      if (cause instanceof PushTimeoutError) throw this.timeoutError(timeoutMinutes, cause)
      throw new GitHubError(
        'Branch publication did not complete. Check Git credentials, push hooks, network, and whether this branch already exists. For HTTPS credentials, run gh auth setup-git. Local work is preserved.',
        'failed',
        { cause }
      )
    }
  }

  async git(cwd: string, args: string[], maxBuffer = 2_000_000): Promise<string> {
    try {
      return (await git(cwd, args, { timeout: 20_000, maxBuffer })).trim()
    } catch (cause) {
      throw new GitHubError(
        'Git operation failed. Check the workspace, branch, and repository configuration.',
        'failed',
        { cause }
      )
    }
  }

  async inspectBranch(
    cwd: string,
    baseCommit: string
  ): Promise<{
    branch: string
    headCommit: string
    clean: boolean
  }> {
    const branch = await this.git(cwd, ['symbolic-ref', '--short', 'HEAD'])
    const headCommit = await this.git(cwd, ['rev-parse', 'HEAD'])
    await this.git(cwd, ['merge-base', '--is-ancestor', baseCommit, headCommit])
    return {
      branch,
      headCommit,
      clean: !(await this.git(cwd, ['status', '--porcelain=v1', '--untracked-files=all']))
    }
  }

  async inspect(
    cwd: string,
    baseCommit: string
  ): Promise<{
    branch: string
    headCommit: string
    clean: boolean
    commits: GitHubCommit[]
  }> {
    const inspected = await this.inspectBranch(cwd, baseCommit)
    // File names can contain anything, so a value that nobody can know separates the commits.
    const separator = randomUUID()
    const log = await this.git(
      cwd,
      [
        'log',
        `--format=${separator}%H%x00%s`,
        '--numstat',
        '-z',
        // Compares a merge with its first parent, but unlike --first-parent also lists what it merged.
        '--diff-merges=first-parent',
        '--no-ext-diff',
        '--no-textconv',
        `${baseCommit}..${inspected.headCommit}`,
        '--'
      ],
      10_000_000
    )
    const commits = log
      .split(separator)
      .slice(1)
      .map((commit): GitHubCommit => {
        const [hash, title] = commit.split('\0', 2)
        const statistics = commit.slice(hash.length + title.length + 2).replace(/^\n/, '')
        return { hash, title, files: parseGitNumstat(statistics) }
      })
    return { ...inspected, commits }
  }

  async push(cwd: string, approval: GitHubApproval): Promise<void> {
    try {
      await this.pushGit(
        cwd,
        [
          'push',
          '--porcelain',
          '--',
          approval.binding.remote,
          `${approval.headCommit}:refs/heads/${approval.branch}`
        ],
        approval.binding.pushTimeoutMinutes ?? DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES
      )
    } catch (cause) {
      if (cause instanceof PushTimeoutError)
        throw this.timeoutError(
          approval.binding.pushTimeoutMinutes ?? DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES,
          cause
        )
      throw new GitHubError(
        'Push did not complete. Check Git credentials, local push hooks, network, and non-fast-forward changes. For GitHub CLI HTTPS credentials, run gh auth setup-git. Cubit never force-pushes.',
        'failed',
        { cause }
      )
    }
  }
  private async pushGit(cwd: string, args: string[], timeoutMinutes: number): Promise<void> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMinutes * 60_000)
    try {
      await git(cwd, args, { ...remoteOptions(0), signal: controller.signal })
    } catch (cause) {
      if (controller.signal.aborted) throw new PushTimeoutError('Push timed out', { cause })
      throw cause
    } finally {
      clearTimeout(timer)
    }
  }

  private timeoutError(minutes: number, cause: unknown): GitHubError {
    return new GitHubError(
      `Push timed out after reaching the configured limit of ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}. If a longer push routine is expected, increase the limit in Project GitHub settings. Local work is preserved.`,
      'failed',
      { cause }
    )
  }
}
