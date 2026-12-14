import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { GitHubWorkspace } from '../integrations/github/GitHubWorkspace.ts'

const execute = promisify(execFile)

export async function mergeLocalReview(
  repository: string,
  sourceBranch: string | undefined,
  commit: string
): Promise<void> {
  if (!sourceBranch)
    throw new Error('The Work Item has no recorded source branch. Merge its changes manually.')
  const git = (args: string[]): Promise<{ stdout: string; stderr: string }> =>
    execute('git', args, { cwd: repository, windowsHide: true })
  if ((await new GitHubWorkspace().remotes(repository)).length)
    throw new Error(
      'This Project has a valid GitHub remote. Open the pull request details instead.'
    )
  const branch = (await git(['branch', '--show-current'])).stdout.trim()
  if (branch !== sourceBranch)
    throw new Error(
      `Check out the Work Item's source branch (${sourceBranch}) before completing Review.`
    )
  if ((await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout)
    throw new Error(
      'The Project repository has uncommitted changes. Commit or discard them before completing Review.'
    )
  const head = (await git(['rev-parse', '--verify', 'HEAD^{commit}'])).stdout.trim()
  try {
    await git(['merge-tree', '--write-tree', head, commit])
  } catch (error) {
    if (Number((error as NodeJS.ErrnoException).code) !== 1)
      throw new Error(
        'Could not check the local merge. Check the Git installation and repository, then retry.'
      )
    throw new Error(
      'The Work Item cannot be merged cleanly into its source branch. Resolve the merge manually, then retry Review completion.'
    )
  }
  if ((await new GitHubWorkspace().remotes(repository)).length)
    throw new Error(
      'This Project has a valid GitHub remote. Open the pull request details instead.'
    )
  if (
    (await git(['branch', '--show-current'])).stdout.trim() !== sourceBranch ||
    (await git(['rev-parse', '--verify', 'HEAD^{commit}'])).stdout.trim() !== head ||
    (await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout
  )
    throw new Error(
      'The Project repository changed during Review completion. Inspect it and retry.'
    )
  try {
    await git(['merge', '--no-edit', '--', commit])
  } catch {
    throw new Error(
      'The local merge failed. Inspect the Project repository and resolve any merge before retrying.'
    )
  }
}
