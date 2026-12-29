import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { isInsideWorkspace } from '../../repository/isInsideWorkspace.ts'
import type { ReadOnlyCommandExecution } from '../runtimeMessages.ts'

// Codex can report the shell invocation around the command. Recognize only simple
// invocations of common shells, with the entire script in one quoted argument.
const posixShell = /^(?:\/(?:usr\/)?bin\/)?(?:bash|sh|zsh) -(?:l?c) ('[^']*'|"[^"]*")$/
const powerShell =
  /^(?:pwsh(?:\.exe)?|powershell(?:\.exe)?|"[a-z]:\\Program Files\\PowerShell\\\d+\\pwsh\.exe") (?:-NoProfile )?-Command ('[^']*'|"[^"]*")$/i
const fileArgument = String.raw`("[^"]+"|'[^']+'|[^ '"]+)`
const catCommand = new RegExp(String.raw`^cat (?:-- )?${fileArgument}$`)
const getContentCommand = new RegExp(
  String.raw`^Get-Content (?:-LiteralPath )?${fileArgument}(?: -TotalCount [1-9]\d*)?$`,
  'i'
)

function isFilePath(path: string): boolean {
  const windows = process.platform === 'win32'
  const localPath = windows ? path.replace(/^[a-z]:[\\/]/i, '') : path
  if (!/^[\p{L}\p{N}_. /\\-]+$/u.test(localPath) || path.startsWith('-')) return false
  if (windows ? /^[\\/]/.test(path) : path.includes('\\')) return false
  return localPath.split(windows ? /[\\/]/ : '/').every((part) => {
    if (part === '..') return false
    // Avoid Windows path aliases, devices and drive-relative paths.
    return (
      !windows ||
      part === '.' ||
      (!/[ .]$/.test(part) && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))
    )
  })
}

/** Counts a successful Codex shell command only when we can interpret the entire command. */
export function codexRepositoryEvidence(
  repository: string,
  { command, cwd, exitCode, status }: ReadOnlyCommandExecution
): 'listing' | 'reading' | undefined {
  if (status !== 'completed' || exitCode !== 0 || !isAbsolute(cwd) || /\p{Cc}/u.test(command))
    return

  const text = command.trim()
  const posixWrapper = posixShell.exec(text)
  const wrapper = posixWrapper ?? powerShell.exec(text)
  const script = wrapper ? wrapper[1].slice(1, -1) : text
  if (posixWrapper && script.includes('\\')) return
  try {
    const directory = realpathSync.native(cwd)
    if (!isInsideWorkspace(repository, directory)) return
    if (script === 'git ls-files' && isInsideWorkspace(directory, repository)) return 'listing'

    const argument = (catCommand.exec(script) ?? getContentCommand.exec(script))?.[1]
    if (!argument) return
    const path = /^['"]/.test(argument) ? argument.slice(1, -1) : argument
    if (!isFilePath(path)) return
    const file = realpathSync.native(resolve(directory, path))
    if (isInsideWorkspace(repository, file) && statSync(file).isFile()) return 'reading'
  } catch {
    // An unavailable or unresolvable path supplies no evidence.
  }
  return undefined
}
