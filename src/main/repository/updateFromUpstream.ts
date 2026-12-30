import { UserFacingError } from '../UserFacingError.ts'
import { currentBranch, descendsFrom, git, remoteOptions } from './git.ts'
import { hasUncommittedChanges } from './workspaceChanges.ts'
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

/** Git's automatic maintenance can outlast the time limit, as Windows runs it in the foreground. */
const withoutMaintenance = ['-c', 'maintenance.auto=false']

/** Whether a commit changes a submodule that is checked out, which a merge would leave outdated. */
async function changesSubmodules(cwd: string, commit: string): Promise<boolean> {
  const paths = (await git(cwd, ['submodule', 'foreach', '--quiet', 'echo "$sm_path"']))
    .split(/\r?\n/)
    .filter(Boolean)
  if (!paths.length) return false
  return (
    (await git(cwd, [
      ...['--literal-pathspecs', 'diff', '--name-only', '--ignore-submodules=none'],
      ...['HEAD', commit, '--', ...paths]
    ])) !== ''
  )
}

/**
 * Fetches the upstream of the checked-out branch and fast-forwards the branch if it is only behind.
 * Without an upstream, or with only unpushed commits, the branch stays as it is. So does a branch
 * with commits of its own that tracks another branch, such as a feature branch made from `main`.
 */
export async function updateFromUpstream(cwd: string): Promise<void> {
  try {
    const branch = await currentBranch(cwd)
    const upstream = branch ? await findUpstream(cwd, branch) : null
    if (!upstream) return

    await git(
      cwd,
      [
        ...withoutMaintenance,
        ...['fetch', '--no-recurse-submodules', '--', upstream.remote, upstream.remoteRef]
      ],
      remoteOptions()
    ).catch((cause) => {
      throw new UserFacingError(
        `Could not fetch the latest commits of "${branch}". Check your network, Git credentials, that its upstream branch still exists, and that no other Git command is running, then retry.`,
        { cause }
      )
    })
    // A fetch can take long enough for the user to go on working in the repository.
    if ((await currentBranch(cwd)) !== branch || (await hasUncommittedChanges(cwd)))
      throw new UserFacingError(
        'The Project repository changed while its latest commits were fetched. Inspect it and retry.'
      )
    if (await descendsFrom(cwd, upstream.ref, 'HEAD')) return
    if (!(await descendsFrom(cwd, 'HEAD', upstream.ref))) {
      if (upstream.remoteRef !== `refs/heads/${branch}`) return
      throw new UserFacingError(
        `The branch "${branch}" and its upstream have diverged. Merge or rebase it in the Project repository, then retry.`
      )
    }
    if (await changesSubmodules(cwd, upstream.ref))
      throw new UserFacingError(
        `The latest commits of "${branch}" change a submodule. Run "git pull --recurse-submodules" in the Project repository, then retry.`
      )
    // By default, Git would silently replace ignored files that the upstream now tracks.
    // No timeout, as stopping Git here could leave a half-updated checkout, so no hooks that may hang.
    await git(
      cwd,
      [
        ...withoutMaintenance,
        ...['-c', 'core.hooksPath=/dev/null'],
        ...['merge', '--quiet', '--ff-only', '--no-overwrite-ignore', upstream.ref]
      ],
      { env: remoteOptions().env }
    ).catch((cause) => {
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
