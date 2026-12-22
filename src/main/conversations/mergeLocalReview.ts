import { UserFacingError } from '../UserFacingError.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { GitHubWorkspace } from '../integrations/github/GitHubWorkspace.ts'

const execute = promisify(execFile)

type GitRunner = (args: string[]) => Promise<{ stdout: string; stderr: string }>

async function verifyLocalCheckout(
  git: GitRunner,
  workspace: GitHubWorkspace,
  repository: string,
  sourceBranch: string,
  expectedHead?: string
): Promise<string> {
  if ((await workspace.remotes(repository)).length)
    throw new UserFacingError(
      'This Project has a valid GitHub remote. Open the pull request details instead.'
    )
  const branch = (await git(['branch', '--show-current'])).stdout.trim()
  const status = (await git(['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout
  const head = (await git(['rev-parse', '--verify', 'HEAD^{commit}'])).stdout.trim()
  if (expectedHead !== undefined) {
    if (branch !== sourceBranch || head !== expectedHead || status)
      throw new UserFacingError(
        'The Project repository changed during Review completion. Inspect it and retry.'
      )
    return head
  }
  if (branch !== sourceBranch)
    throw new UserFacingError(
      `Check out the Work Item's source branch (${sourceBranch}) before completing Review.`
    )
  if (status)
    throw new UserFacingError(
      'The Project repository has uncommitted changes. Commit or discard them before completing Review.'
    )
  return head
}

export async function mergeLocalReview(
  repository: string,
  sourceBranch: string | undefined,
  commit: string
): Promise<void> {
  if (!sourceBranch)
    throw new UserFacingError(
      'The Work Item has no recorded source branch. Merge its changes manually.'
    )
  const git: GitRunner = (args) => execute('git', args, { cwd: repository, windowsHide: true })
  const workspace = new GitHubWorkspace()
  const head = await verifyLocalCheckout(git, workspace, repository, sourceBranch)
  try {
    await git(['merge-tree', '--write-tree', head, commit])
  } catch (error) {
    if (Number((error as NodeJS.ErrnoException).code) !== 1)
      throw new UserFacingError(
        'Could not check the local merge. Check the Git installation and repository, then retry.'
      )
    throw new UserFacingError(
      'The Work Item cannot be merged cleanly into its source branch. Resolve the merge manually, then retry Review completion.'
    )
  }
  await verifyLocalCheckout(git, workspace, repository, sourceBranch, head)
  try {
    await git(['merge', '--no-edit', '--', commit])
  } catch {
    throw new UserFacingError(
      'The local merge failed. Inspect the Project repository and resolve any merge before retrying.'
    )
  }
}
