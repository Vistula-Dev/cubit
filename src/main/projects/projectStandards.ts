import { UserFacingError } from '../UserFacingError.ts'
import { errorCode } from '../errorCode.ts'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { git } from '../repository/git.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'

const standardName =
  /^(?:readme|contributing|agents|claude|coding[_-]?standards|coding[_-]?guidelines|code[_-]?style|styleguide|development)\.(?:md|mdx|rst|txt)$/i

export async function discoverProjectStandards(cwd: string): Promise<string[]> {
  const files = await git(cwd, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    maxBuffer: 10_000_000
  })
  return [
    ...new Set(
      files
        .split('\0')
        .filter(
          (path) =>
            standardName.test(path.split('/').at(-1) ?? '') ||
            path === '.cursorrules' ||
            path === '.github/copilot-instructions.md' ||
            /^\.github\/instructions\/.+\.instructions\.md$/.test(path) ||
            /^\.cursor\/rules\/.+\.mdc$/.test(path) ||
            /^\.claude\/rules\/.+\.md$/.test(path)
        )
    )
  ].sort()
}

export async function resolveStandardFile(cwd: string, path: string): Promise<string> {
  if (isAbsolute(path) || /^[a-z]:/i.test(path))
    throw new UserFacingError('Standards must be repository-relative files.')
  const root = await realpath(cwd)
  const target = await realpath(resolve(root, path)).catch((cause: unknown) => {
    if (errorCode(cause) !== 'ENOENT') throw cause
    throw new UserFacingError(`${path} was not found in the repository.`)
  })
  if (target === root || !isInsideWorkspace(root, target))
    throw new UserFacingError('Standards files must stay inside the repository.')
  const info = await stat(target)
  if (!info.isFile() || info.size > 2_000_000)
    throw new UserFacingError('Standards must be text files smaller than 2 MB.')
  return target
}
