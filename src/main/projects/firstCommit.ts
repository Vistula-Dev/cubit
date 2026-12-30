import { git, gitErrorOutput, hasCommit } from '../repository/git.ts'
import { withTemporaryIndex } from '../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** The files that a first commit could include: all that exist and are not ignored. */
export async function listFiles(cwd: string): Promise<string[]> {
  const output = await withTemporaryIndex((options) =>
    git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'], {
      ...options,
      maxBuffer: 10_000_000
    })
  )
  return output.split('\0').filter(Boolean)
}

/**
 * Makes the first commit of a repository from the files that the user saw, or an empty one without
 * any. Returns false and changes nothing when there is a commit already.
 */
export async function makeFirstCommit(
  cwd: string,
  message: string,
  files: string[]
): Promise<boolean> {
  try {
    if (await hasCommit(cwd)) return false
    await requireIdentity(cwd)
    if (files.length) await requireSameFiles(cwd, files)
    return await withTemporaryIndex(async (options) => {
      if (files.length) await git(cwd, ['add', '-A', '--', '.'], options)
      // Everything above takes time in which a terminal can commit.
      if (await hasCommit(cwd)) return false
      await git(cwd, ['commit', '--allow-empty', '-m', message], options)
      if (files.length) await git(cwd, ['read-tree', 'HEAD'])
      return true
    })
  } catch (error) {
    if (error instanceof UserFacingError) throw error
    throw new WorkspaceGitError('make the first commit', error)
  }
}

async function requireSameFiles(cwd: string, files: string[]): Promise<void> {
  if (files.join('\0') !== (await listFiles(cwd)).join('\0'))
    throw new UserFacingError('The files changed since they were listed. Check them and retry.')
  // Git would record only a link to it, without its files.
  const nested = files.find((file) => file.endsWith('/'))
  if (nested)
    throw new UserFacingError(
      `${nested} is a Git repository of its own. Ignore or move it before including the files.`
    )
}

/** Refuses with Git's own instruction when Git does not know whose commit it would be. */
async function requireIdentity(cwd: string): Promise<void> {
  for (const identity of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    try {
      // Git translates its messages, which would hide where the instruction begins and ends.
      await git(cwd, ['var', identity], { env: { ...process.env, LC_ALL: 'C' } })
    } catch (cause) {
      const output = gitErrorOutput(cause) ?? ''
      const instruction = /\*{3} (Please tell me who you are\.[\s\S]*?)\s*(?:\nfatal:|$)/.exec(
        output
      )
      if (!instruction) throw cause
      throw new UserFacingError(instruction[1], { cause })
    }
  }
}
