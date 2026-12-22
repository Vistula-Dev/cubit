import { UserFacingError } from '../UserFacingError.ts'
import { execFile } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const standardName =
  /^(?:readme|contributing|agents|claude|coding[_-]?standards|coding[_-]?guidelines|code[_-]?style|styleguide|development)\.(?:md|mdx|rst|txt)$/i

export async function discoverProjectStandards(cwd: string): Promise<string[]> {
  const { stdout } = await execute(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd,
      windowsHide: true,
      maxBuffer: 10_000_000
    }
  )
  return [
    ...new Set(
      stdout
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
  const target = await realpath(resolve(root, path))
  const local = relative(root, target)
  if (
    !local ||
    local === '..' ||
    local.startsWith('../') ||
    local.startsWith('..\\') ||
    isAbsolute(local)
  )
    throw new UserFacingError('Standards files must stay inside the repository.')
  const info = await stat(target)
  if (!info.isFile() || info.size > 2_000_000)
    throw new UserFacingError('Standards must be text files smaller than 2 MB.')
  return target
}
