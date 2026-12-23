import { access, mkdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { errorCode } from '../errorCode.ts'
import { git } from '../repository/git.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** Creates a new repository folder and returns its canonical checkout directory. */
export async function initializeRepository(parent: string, name: string): Promise<string> {
  const location = /^~(?:[/\\]|$)/.test(parent) ? join(homedir(), parent.slice(2)) : parent
  if (!isAbsolute(location))
    throw new UserFacingError(
      'Choose an absolute repository parent location or a path starting with ~/.'
    )
  const destination = join(location, name)
  try {
    await mkdir(location, { recursive: true })
    await mkdir(destination)
  } catch (cause) {
    throw new UserFacingError(
      errorCode(cause) === 'EEXIST'
        ? 'The repository destination already exists. Choose a different name or location.'
        : 'The repository folder could not be created. Check the location and its permissions.',
      { cause }
    )
  }
  try {
    await git(destination, ['init'])
  } catch (cause) {
    throw new UserFacingError(
      `${gitDiagnostic(cause) ?? 'Git initialization failed.'} The new folder was kept; remove it or choose another name before retrying.`,
      { cause }
    )
  }
  return resolveRepository(destination)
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
