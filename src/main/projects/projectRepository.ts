import { access, mkdir, opendir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { RepositoryRecovery, RepositoryState } from '../../shared/projects.ts'
import { errorCode } from '../errorCode.ts'
import { currentBranch, git, hasCommit } from '../repository/git.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { listFiles } from './firstCommit.ts'
import { RepositoryRecoveryError } from './RepositoryRecoveryError.ts'

/** Counting stops here, so that a huge folder does not hold up the answer. */
const countedFiles = 10_000

/**
 * Creates a new repository folder and returns its canonical checkout directory. A folder that
 * already exists is only used with the recovery that the user chose for it.
 */
export async function createRepository(
  parent: string,
  name: string,
  recovery?: RepositoryRecovery
): Promise<string> {
  const location = /^~(?:[/\\]|$)/.test(parent) ? join(homedir(), parent.slice(2)) : parent
  if (!isAbsolute(location))
    throw new UserFacingError(
      'Choose an absolute repository parent location or a path starting with ~/.'
    )
  const destination = join(location, name)
  if (recovery === 'use') {
    const repository = await resolveRepository(destination)
    if (repository === (await realpath(destination))) return repository
    throw await existingDestination(destination)
  }
  try {
    await mkdir(location, { recursive: true })
    await mkdir(destination, { recursive: recovery === 'initialize' })
  } catch (cause) {
    if (errorCode(cause) === 'EEXIST') throw await existingDestination(destination)
    throw new UserFacingError(
      'The repository folder could not be created. Check the location and its permissions.',
      { cause }
    )
  }
  try {
    await git(destination, ['init'])
  } catch (cause) {
    throw new RepositoryRecoveryError(
      `${gitDiagnostic(cause) ?? 'Git initialization failed.'} The folder was kept.`,
      'initialize',
      { cause }
    )
  }
  return resolveRepository(destination)
}

/** Explains what is already at the destination of a new repository and offers what fits. */
async function existingDestination(destination: string): Promise<UserFacingError> {
  const directory = await stat(destination).catch(() => null)
  if (!directory?.isDirectory())
    return new UserFacingError(
      'The repository destination already exists and is not a folder. Choose a different name or location.'
    )
  const insideGitDirectory = await git(destination, ['rev-parse', '--is-inside-git-dir']).catch(
    (cause) => {
      const diagnostic = gitDiagnostic(cause)
      if (diagnostic) throw new UserFacingError(diagnostic, { cause })
      return null
    }
  )
  if (insideGitDirectory?.trim() === 'true')
    return new UserFacingError(
      'The folder already exists and is a bare Git repository. Choose a different name or location.'
    )
  // A folder inside another repository has no repository of its own.
  if (
    insideGitDirectory &&
    (await resolveRepository(destination)) === (await realpath(destination))
  )
    return new RepositoryRecoveryError('The folder already exists and is a Git repository.', 'use')
  const files = await countFiles(destination)
  return new RepositoryRecoveryError(
    files
      ? `The folder already exists without a Git repository. It has ${files === countedFiles ? `at least ${files}` : files} ${files === 1 ? 'file, which stays' : 'files, which stay'} untouched.`
      : 'The folder already exists and is empty.',
    'initialize'
  )
}

/** Counts the files in a folder, without those of an incomplete Git repository. */
async function countFiles(directory: string): Promise<number> {
  let files = 0
  try {
    for await (const entry of await opendir(directory, { recursive: true })) {
      if (entry.isDirectory() || relative(directory, entry.parentPath).split(sep)[0] === '.git')
        continue
      if (++files === countedFiles) break
    }
  } catch (cause) {
    throw new UserFacingError(
      'The folder already exists and could not be read. Check its permissions or choose a different name.',
      { cause }
    )
  }
  return files
}

/** Whether agents can start from the repository, and what its first commit could include. */
export async function repositoryState(location: string): Promise<RepositoryState> {
  try {
    const folder = await resolveRepository(location)
    if (await hasCommit(folder)) return { status: 'ready' }
    const [branch, files] = await Promise.all([
      currentBranch(folder),
      // Too many files to list must not stand in the way of an empty commit.
      listFiles(folder).catch(() => null)
    ])
    return { status: 'noCommit', folder, branch, files }
  } catch (error) {
    if (error instanceof UserFacingError) return { status: 'unreachable', reason: error.message }
    throw error
  }
}

/** The canonical checkout directory of the repository that contains a location. */
export async function resolveRepository(location: string): Promise<string> {
  const directory = await stat(location).catch((cause) => {
    throw new UserFacingError(
      errorCode(cause) === 'ENOENT'
        ? 'Repository directory does not exist.'
        : 'Repository directory could not be accessed. Check its permissions.',
      { cause }
    )
  })
  if (!directory.isDirectory()) throw new UserFacingError('Repository location is not a directory.')

  const output = await git(location, [
    'rev-parse',
    '--is-inside-work-tree',
    '--show-toplevel'
  ]).catch(async (cause) => {
    throw new UserFacingError(gitDiagnostic(cause) ?? (await notARepository(location)), { cause })
  })
  const [insideWorkTree, topLevel] = output.trim().split(/\r?\n/)
  if (insideWorkTree !== 'true' || !topLevel)
    throw new UserFacingError(await notARepository(location))
  return realpath(topLevel).catch((cause) => {
    throw new UserFacingError(
      'The repository checkout could not be resolved to a canonical directory.',
      { cause }
    )
  })
}

async function notARepository(location: string): Promise<string> {
  const hasGitMetadata = await access(join(location, '.git')).then(
    () => true,
    () => false
  )
  return hasGitMetadata
    ? 'The selected directory is not a valid Git repository with a working tree.'
    : 'The selected directory is not a Git repository.'
}

function gitDiagnostic(error: unknown): string | null {
  if (errorCode(error) === 'ENOENT')
    return 'Git is unavailable. Install Git and ensure it is on PATH.'
  const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr) : ''
  if (/dubious ownership|safe\.directory/i.test(stderr))
    return 'Git blocked this repository as unsafe. Add it to Git safe.directory and try again.'
  if (/permission denied|access is denied/i.test(stderr))
    return 'Git could not access this repository. Check its permissions.'
  return null
}
