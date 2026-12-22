import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { userData } from './app'

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim()
}

export async function writeFiles(directory: string, files: Record<string, string>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    const path = join(directory, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, content)
  }
}

/** Creates a repository with these files in one commit on `main`. */
export async function createRepository(files: Record<string, string> = {}): Promise<string> {
  const repository = join(userData, 'repository')
  await mkdir(repository)
  git(repository, 'init', '--initial-branch=main')
  git(repository, 'config', 'user.name', 'E2E')
  git(repository, 'config', 'user.email', 'e2e@example.com')
  await writeFiles(repository, files)
  git(repository, 'add', '.')
  git(repository, 'commit', '--allow-empty', '-m', 'Initial commit')
  return repository
}

/** Pushes the repository to a bare one that stands in for its GitHub repository. */
export function connectGitHubRemote(repository: string, name: string, branches: string[]): string {
  const bare = join(userData, 'remote.git').replaceAll('\\', '/')
  execFileSync('git', ['init', '--bare', bare], { windowsHide: true })
  for (const branch of branches) git(repository, 'push', bare, `HEAD:refs/heads/${branch}`)
  git(repository, 'remote', 'add', 'origin', `git@github.com:${name}.git`)
  // Git passes the host and `git-receive-pack '<repository>'`; only the command name is used.
  git(repository, 'config', 'core.sshCommand', `sh -c 'exec \${2%% *} "${bare}"' ssh`)
  git(repository, 'config', 'ssh.variant', 'simple')
  return bare
}
