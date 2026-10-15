import { access, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { powerShellIntegration } from './powerShellIntegration.ts'
import { basename, delimiter, join } from 'node:path'
import type { TerminalShell } from '../../shared/terminal.ts'

export interface ShellProfile extends TerminalShell {
  executable: string
  args: string[]
}
export async function discoverShells(): Promise<ShellProfile[]> {
  const windows = process.platform === 'win32'
  const candidates = windows
    ? [
        process.env.ComSpec,
        'pwsh.exe',
        'powershell.exe',
        'cmd.exe',
        join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
      ]
    : [
        process.env.SHELL,
        ...(await readFile('/etc/shells', 'utf8').catch(() => '')).split(/\r?\n/),
        '/bin/sh'
      ]
  const profiles: ShellProfile[] = []
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith('#') || !candidate.trim()) continue
    const locations =
      candidate.includes('/') || candidate.includes('\\')
        ? [candidate]
        : (process.env.PATH ?? '').split(delimiter).map((directory) => join(directory, candidate))
    for (const executable of locations) {
      if (
        !(await access(executable, windows ? constants.F_OK : constants.X_OK).then(
          () => true,
          () => false
        ))
      )
        continue
      if (
        !profiles.some((profile) => profile.executable.toLowerCase() === executable.toLowerCase())
      ) {
        const name = basename(executable).replace(/\.exe$/i, '')
        profiles.push({
          id: executable,
          executable,
          name,
          args:
            name === 'pwsh' || name === 'powershell'
              ? ['-NoExit', '-Command', powerShellIntegration]
              : name === 'bash' || name === 'zsh'
                ? ['-l']
                : []
        })
      }
      break
    }
  }
  return profiles
}
