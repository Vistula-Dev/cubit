import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type {
  GitHubApproval,
  GitHubCommit,
  GitHubBinding
} from '../../shared/integrations/github/contracts.ts'
import { parseGitNumstat } from './parseGitNumstat.ts'
import { GitHubError } from '../integrations/github/GitHubError.ts'

const execute = promisify(execFile)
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
        await execute('git', ['ls-remote', '--heads', '--', target, `refs/heads/${branch}`], {
          cwd,
          windowsHide: true,
          timeout: 30000,
          maxBuffer: 1_000_000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
        })
      ).stdout.trim()
      if (!output) return null
      const lines = output.split(/\r?\n/)
      const [commit, ref] = lines[0].split(/\s+/)
      if (lines.length !== 1 || ref !== `refs/heads/${branch}` || !/^[0-9a-f]{40,64}$/.test(commit))
        throw new Error('Invalid remote branch response.')
      return commit
    } catch {
      throw new GitHubError(
        'Could not verify the remote branch. Check Git credentials, repository access, and network, then refresh. Local work is preserved.'
      )
    }
  }

  async createBranch(
    cwd: string,
    target: string,
    branch: string,
    baseCommit: string
  ): Promise<void> {
    try {
      await execute(
        'git',
        [
          'push',
          '--porcelain',
          `--force-with-lease=refs/heads/${branch}:`,
          '--',
          target,
          `${baseCommit}:refs/heads/${branch}`
        ],
        {
          cwd,
          windowsHide: true,
          timeout: 120000,
          maxBuffer: 1_000_000,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
        }
      )
    } catch {
      throw new GitHubError(
        'Branch publication did not complete. Check Git credentials, push hooks, network, and whether this branch already exists. For HTTPS credentials, run gh auth setup-git. Refresh before retrying; local work is preserved.'
      )
    }
  }

  async git(cwd: string, args: string[]): Promise<string> {
    try {
      return (
        await execute('git', args, { cwd, windowsHide: true, timeout: 20000, maxBuffer: 2_000_000 })
      ).stdout.trim()
    } catch {
      throw new GitHubError(
        'Git operation failed. Check the workspace, branch, and repository configuration.'
      )
    }
  }

  async remotes(cwd: string, push = true): Promise<GitHubRemote[]> {
    const names = (await this.git(cwd, ['remote'])).split(/\r?\n/).filter(Boolean)
    const remotes: GitHubRemote[] = []
    for (const name of names) {
      const urls = (
        await this.git(cwd, ['remote', 'get-url', ...(push ? ['--push'] : []), '--all', name])
      ).split(/\r?\n/)
      if (urls.length !== 1) continue
      const repository = parseGitHubRemote(urls[0])
      if (repository) remotes.push({ name, ...repository })
    }
    return remotes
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
    const hashes = (
      await this.git(cwd, ['log', '--format=%H', `${baseCommit}..${inspected.headCommit}`, '--'])
    )
      .split(/\r?\n/)
      .filter(Boolean)
    const commits: GitHubCommit[] = []
    for (const hash of hashes) {
      const [title, statistics] = await Promise.all([
        this.git(cwd, ['show', '-s', '--format=%s', hash, '--']),
        this.git(cwd, [
          'show',
          '--format=',
          '--numstat',
          '-z',
          '--first-parent',
          '--no-ext-diff',
          '--no-textconv',
          hash,
          '--'
        ])
      ])
      commits.push({ hash, title, files: parseGitNumstat(statistics) })
    }
    return { ...inspected, commits }
  }

  async push(cwd: string, approval: GitHubApproval): Promise<void> {
    try {
      await execute(
        'git',
        [
          'push',
          '--porcelain',
          '--',
          approval.binding.remote,
          `${approval.headCommit}:refs/heads/${approval.branch}`
        ],
        {
          cwd,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
          windowsHide: true,
          timeout: 120000,
          maxBuffer: 1_000_000
        }
      )
    } catch {
      throw new GitHubError(
        'Push did not complete. Check Git credentials, local push hooks, network, and non-fast-forward changes. For GitHub CLI HTTPS credentials, run gh auth setup-git. The remote may already have received the commit; refresh before retrying. Cubit never force-pushes.'
      )
    }
  }
}
