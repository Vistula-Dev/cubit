import { errorCode } from '../../errorCode.ts'
import { currentBranch, git, gitHubRemotes, headCommit } from '../../repository/git.ts'
import { hasUncommittedChanges } from '../../repository/workspaceChanges.ts'
import { UserFacingError } from '../../UserFacingError.ts'

async function verifyLocalCheckout(
  repository: string,
  sourceBranch: string,
  expectedHead?: string
): Promise<string> {
  if ((await gitHubRemotes(repository)).length)
    throw new UserFacingError(
      'This Project has a valid GitHub remote. Open the pull request details instead.'
    )
  const branch = await currentBranch(repository)
  const changed = await hasUncommittedChanges(repository)
  const head = await headCommit(repository)
  if (expectedHead !== undefined) {
    if (branch !== sourceBranch || head !== expectedHead || changed)
      throw new UserFacingError(
        'The Project repository changed during Review completion. Inspect it and retry.'
      )
    return head
  }
  if (branch !== sourceBranch)
    throw new UserFacingError(
      `Check out the Work Item's source branch (${sourceBranch}) before completing Review.`
    )
  if (changed)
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
  const head = await verifyLocalCheckout(repository, sourceBranch)
  try {
    await git(repository, ['merge-tree', '--write-tree', head, commit])
  } catch (error) {
    if (errorCode(error) !== 1)
      throw new UserFacingError(
        'Could not check the local merge. Check the Git installation and repository, then retry.',
        { cause: error }
      )
    throw new UserFacingError(
      'The Work Item cannot be merged cleanly into its source branch. Resolve the merge manually, then retry Review completion.',
      { cause: error }
    )
  }
  await verifyLocalCheckout(repository, sourceBranch, head)
  try {
    await git(repository, ['merge', '--no-edit', '--', commit])
  } catch (error) {
    throw new UserFacingError(
      'The local merge failed. Inspect the Project repository and resolve any merge before retrying.',
      { cause: error }
    )
  }
}
