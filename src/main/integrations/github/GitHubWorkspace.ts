import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { GitHubApproval } from '../../../shared/integrations/github/contracts.ts'
import { GitHubError } from './GitHubError.ts'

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

  async remotes(cwd: string): Promise<GitHubRemote[]> {
    const names = (await this.git(cwd, ['remote'])).split(/\r?\n/).filter(Boolean)
    const remotes: GitHubRemote[] = []
    for (const name of names) {
      const urls = (await this.git(cwd, ['remote', 'get-url', '--push', '--all', name])).split(
        /\r?\n/
      )
      if (urls.length !== 1) continue
      const repository = parseGitHubRemote(urls[0])
      if (repository) remotes.push({ name, ...repository })
    }
    return remotes
  }

  async inspect(
    cwd: string,
    baseCommit: string
  ): Promise<{
    branch: string
    headCommit: string
    clean: boolean
    commits: string
    changedFiles: string
  }> {
    const branch = await this.git(cwd, ['symbolic-ref', '--short', 'HEAD'])
    const headCommit = await this.git(cwd, ['rev-parse', 'HEAD'])
    await this.git(cwd, ['merge-base', '--is-ancestor', baseCommit, headCommit])
    return {
      branch,
      headCommit,
      clean: !(await this.git(cwd, ['status', '--porcelain=v1', '--untracked-files=all'])),
      commits: await this.git(cwd, ['log', '--format=%h %s', `${baseCommit}..${headCommit}`, '--']),
      changedFiles: await this.git(cwd, [
        'diff',
        '--stat',
        '--no-ext-diff',
        '--no-textconv',
        `${baseCommit}...${headCommit}`,
        '--'
      ])
    }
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
