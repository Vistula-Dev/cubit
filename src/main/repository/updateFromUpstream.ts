import { UserFacingError } from '../UserFacingError.ts'
import { currentBranch, descendsFrom, git, remoteOptions } from './git.ts'
import { WorkspaceGitError } from './WorkspaceGitError.ts'

interface Upstream {
  ref: string
  remote: string
  remoteRef: string
}

async function findUpstream(cwd: string, branch: string): Promise<Upstream | null> {
  const format = '%(upstream)%0a%(upstream:remotename)%0a%(upstream:remoteref)'
  const [ref, remote, remoteRef] = (
    await git(cwd, ['for-each-ref', `--format=${format}`, `refs/heads/${branch}`])
  ).split(/\r?\n/)
  return ref && remote && remoteRef ? { ref, remote, remoteRef } : null
}

/**
 * Fetches the upstream of the checked-out branch and fast-forwards the branch if it is only behind.
 * Without an upstream, or with only unpushed commits, the branch stays as it is.
 */
export async function updateFromUpstream(cwd: string): Promise<void> {
  try {
    const branch = await currentBranch(cwd)
    const upstream = branch ? await findUpstream(cwd, branch) : null
    if (!upstream) return

    await git(cwd, ['fetch', '--', upstream.remote, upstream.remoteRef], remoteOptions()).catch(
      (cause) => {
        throw new UserFacingError(
          `Could not fetch the latest commits of "${branch}". Check your network, Git credentials, and that its upstream branch still exists, then retry.`,
          { cause }
        )
      }
    )
    if (await descendsFrom(cwd, upstream.ref, 'HEAD')) return
    if (!(await descendsFrom(cwd, 'HEAD', upstream.ref)))
      throw new UserFacingError(
        `The branch "${branch}" and its upstream have diverged. Merge or rebase it in the Project repository, then retry.`
      )
    // By default, Git would silently replace ignored files that the upstream now tracks.
    // No timeout: stopping Git here could leave a half-updated checkout.
    await git(cwd, ['merge', '--ff-only', '--no-overwrite-ignore', upstream.ref], {
      env: remoteOptions().env
    }).catch((cause) => {
      throw new UserFacingError(
        `Could not fast-forward "${branch}" to its upstream. Update it in the Project repository, then retry.`,
        { cause }
      )
    })
  } catch (error) {
    if (error instanceof UserFacingError) throw error
    throw new WorkspaceGitError('update the Project repository', error)
  }
}
