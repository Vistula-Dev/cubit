import type { GitHubMergeMethod, GitHubMergeOptions, GitHubPullRequest } from './contracts.ts'

export const githubMergeMethodLabels: Record<GitHubMergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Create a merge commit',
  rebase: 'Rebase and merge'
}

/** Why GitHub would refuse to merge the pull request now, or null when it can merge. */
export function mergeBlocker(pr: GitHubPullRequest): string | null {
  if (pr.state !== 'open') return 'The pull request is not open.'
  if (pr.draft) return 'Mark the pull request ready for review before merging.'
  switch (pr.mergeState) {
    case 'clean':
    case 'unstable':
    case 'has_hooks':
      return null
    case 'dirty':
      return 'Resolve the merge conflicts before merging.'
    case 'blocked':
      return 'Branch protection requirements, such as required reviews or checks, are not met yet.'
    case 'behind':
      return 'Update the branch with its target branch before merging.'
    default:
      return 'GitHub is still checking whether this pull request can merge. Refresh shortly.'
  }
}

/** Why auto-merge cannot be enabled, or null when it can. Disabling is always allowed. */
export function autoMergeBlocker(
  pr: GitHubPullRequest,
  options: GitHubMergeOptions | undefined,
  reviewedCommit: string | null | undefined
): string | null {
  if (pr.autoMerge) return null
  if (pr.state !== 'open') return 'The pull request is not open.'
  if (!options?.autoMergeAllowed)
    return 'Turn on “Allow auto-merge” in the GitHub repository settings to use auto-merge.'
  if (pr.draft) return 'Mark the pull request ready for review before enabling auto-merge.'
  if (reviewedCommit !== pr.headCommit)
    return 'Auto-merge requires a successful Review of the pull request’s current commit.'
  return null
}

export const draftAutoMergeReason = 'Drafts are not merged automatically.'

export function autoMergeRefusal(pr: GitHubPullRequest, refusal: string): string {
  if (/pull request is in clean status/i.test(refusal) && !mergeBlocker(pr))
    return 'Not merged automatically. This branch has no required checks or reviewers.'
  return 'Auto-merge was not enabled. ' + refusal
}
