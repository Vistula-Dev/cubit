import { access, readFile, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { powerShellIntegration } from './powerShellIntegration.ts'
import { basename, delimiter, join } from 'node:path'
import type { TerminalShell } from '../../shared/terminal.ts'

export interface ShellProfile extends TerminalShell {
  executable: string
  args: string[]
}

export interface ShellDiscoveryFs {
  access: typeof access
  readFile: typeof readFile
  realpath: typeof realpath
}

export interface DiscoverShellsOptions {
  refresh?: boolean
  fs?: ShellDiscoveryFs
}

interface ShellCacheEntry {
  key: string
  promise: Promise<ShellProfile[]>
}

const defaultFs: ShellDiscoveryFs = { access, readFile, realpath }
let cachedShells: ShellCacheEntry | undefined

function shellCacheKey(): string {
  const windows = process.platform === 'win32'
  return JSON.stringify([
    process.platform,
    process.env.PATH ?? '',
    windows ? (process.env.ComSpec ?? '') : (process.env.SHELL ?? ''),
    windows ? (process.env.ProgramFiles ?? '') : ''
  ])
}

export function clearShellCache(): void {
  cachedShells = undefined
}

export async function discoverShells(options: DiscoverShellsOptions = {}): Promise<ShellProfile[]> {
  const key = shellCacheKey()
  if (!options.refresh && cachedShells?.key === key) return [...(await cachedShells.promise)]
  const promise = probeShells(options.fs ?? defaultFs)
  const entry: ShellCacheEntry = { key, promise }
  cachedShells = entry
  promise.catch(() => {
    if (cachedShells === entry) cachedShells = undefined
  })
  return [...(await promise)]
}

async function probeShells(fsOps: ShellDiscoveryFs): Promise<ShellProfile[]> {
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
        ...(await fsOps.readFile('/etc/shells', 'utf8').catch(() => '')).split(/\r?\n/),
        '/bin/sh'
      ]
  const pathDirectories = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const candidateLocations: string[][] = []
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith('#') || !candidate.trim()) continue
    const locations =
      candidate.includes('/') || candidate.includes('\\')
        ? [candidate]
        : pathDirectories.map((directory) => join(directory, candidate))
    if (locations.length > 0) candidateLocations.push(locations)
  }

  const accessMode = windows ? constants.F_OK : constants.X_OK
  const uniqueLocations = [...new Set(candidateLocations.flat())]
  const probed = await Promise.all(
    uniqueLocations.map(async (executable) => {
      const ok = await fsOps.access(executable, accessMode).then(
        () => true,
        () => false
      )
      if (!ok) return [executable, null] as const
      const canonical = await fsOps.realpath(executable).catch(() => null)
      return [executable, canonical] as const
    })
  )
  const canonicalByPath = new Map<string, string>()
  for (const [executable, canonical] of probed)
    if (canonical !== null) canonicalByPath.set(executable, canonical)

  const profiles: ShellProfile[] = []
  const seen = new Set<string>()
  for (const locations of candidateLocations) {
    for (const executable of locations) {
      const canonical = canonicalByPath.get(executable)
      if (!canonical) continue
      const name = basename(executable).replace(/\.exe$/i, '')
      const identity = windows ? canonical.toLowerCase() : `${name}:${canonical}`
      if (!seen.has(identity)) {
        seen.add(identity)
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
