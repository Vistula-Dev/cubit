import { UserFacingError } from '../UserFacingError.ts'
import { exec, execFile } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { HostedProviderId } from '../../shared/providers.ts'

/** A newer CLI release and the exact command that installs it over the discovered executable. */
export interface ProviderUpdate {
  latest: string
  /** Shown to the user so they can also run it by hand; runs through the shell unless `file` is set. */
  command: string
  file?: string
  args?: string[]
}

export type InstallMethod =
  | { kind: 'claude-native' }
  | { kind: 'antigravity-native' }
  | { kind: 'npm'; prefix: string }
  | { kind: 'pnpm' }
  | { kind: 'bun' }

const packages: Partial<Record<HostedProviderId, string>> = {
  codex: '@openai/codex',
  claude: '@anthropic-ai/claude-code'
}
const antigravityManifestBase =
  'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests'
const lookupTimeoutMs = 5000
const installTimeoutMs = 5 * 60 * 1000
// cmd.exe expands or splits on these even inside quotes.
const unsafeShellPath = /["%^&|<>!]/

/** True when `latest` is a higher plain x.y.z release than `current`; prereleases never are. */
export function isNewerRelease(current: string, latest: string): boolean {
  const parse = (version: string): number[] | undefined =>
    /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
  const from = parse(current)
  const to = parse(latest)
  if (!from || !to) return false
  for (let index = 0; index < 3; index++)
    if (from[index] !== to[index]) return to[index] > from[index]
  return false
}

/** Infers how a CLI was installed from its resolved executable path, like T3 Code does. */
export function installMethod(
  id: HostedProviderId,
  executable: string,
  platform: NodeJS.Platform = process.platform
): InstallMethod | null {
  const path = executable.replaceAll('\\', '/')
  const compare = platform === 'win32' ? path.toLowerCase() : path
  if (
    id === 'claude' &&
    (compare.endsWith('/.local/bin/claude.exe') || compare.includes('/.local/share/claude/'))
  )
    return { kind: 'claude-native' }
  if (
    id === 'antigravity' &&
    (compare.endsWith('/.local/bin/agy') || compare.endsWith('/agy/bin/agy.exe'))
  )
    return { kind: 'antigravity-native' }
  const pkg = packages[id]
  if (!pkg) return null
  const at = compare.indexOf(`/node_modules/${pkg}/`)
  if (at < 0) return null
  if (compare.includes('/.bun/install/global/')) return { kind: 'bun' }
  if (compare.includes('/pnpm/global/')) return { kind: 'pnpm' }
  // npm keeps global packages in <prefix>/node_modules on Windows and <prefix>/lib/node_modules elsewhere.
  const root = path.slice(0, at)
  if (platform === 'win32') return unsafeShellPath.test(root) ? null : { kind: 'npm', prefix: root }
  return root.endsWith('/lib') ? { kind: 'npm', prefix: root.slice(0, -4) || '/' } : null
}

async function updateCommand(
  id: HostedProviderId,
  method: InstallMethod,
  executable: string
): Promise<Omit<ProviderUpdate, 'latest'>> {
  if (method.kind === 'claude-native')
    return { command: 'claude update', file: executable, args: ['update'] }
  if (method.kind === 'antigravity-native')
    return { command: 'agy update', file: executable, args: ['update'] }
  const target = `${packages[id]}@latest`
  if (method.kind !== 'npm') return { command: `${method.kind} add -g ${target}` }
  if (process.platform === 'win32')
    return { command: `npm install -g --prefix "${method.prefix}" ${target}` }
  // GUI launches often lack the user's shell PATH; npm normally sits beside its global prefix.
  const npm = join(method.prefix, 'bin', 'npm')
  const file = await access(npm).then(
    () => npm,
    () => 'npm'
  )
  const args = ['install', '-g', '--prefix', method.prefix, target]
  return { command: `npm ${args.join(' ')}`, file, args }
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(lookupTimeoutMs)])
  })
  if (!response.ok) throw new UserFacingError(`Release lookup failed with ${response.status}.`)
  return (await response.text()).slice(0, 1024 * 1024)
}

// shortcut: always asks the public npm registry, ignoring a custom .npmrc registry or proxy; read npm config if users hit it.
async function npmLatest(id: HostedProviderId, signal: AbortSignal): Promise<string> {
  const body = await fetchText(`https://registry.npmjs.org/${packages[id]}/latest`, signal)
  return z.object({ version: z.string().max(200) }).parse(JSON.parse(body)).version
}

/** Follows the release channel Claude Code's own updater uses for this configuration. */
async function claudeLatest(configDirectory: string | null, signal: AbortSignal): Promise<string> {
  const settings = join(configDirectory ?? join(homedir(), '.claude'), 'settings.json')
  const channel = await readFile(settings, 'utf8')
    .then((text) =>
      z.object({ autoUpdatesChannel: z.enum(['latest', 'stable']) }).parse(JSON.parse(text))
    )
    .then((parsed) => parsed.autoUpdatesChannel)
    .catch(() => 'latest' as const)
  const body = await fetchText(
    `https://downloads.claude.ai/claude-code-releases/${channel}`,
    signal
  )
  return z.string().max(200).parse(body.trim())
}

async function antigravityLatest(signal: AbortSignal): Promise<string> {
  if (!['darwin', 'linux', 'win32'].includes(process.platform))
    throw new UserFacingError('Unsupported OS.')
  if (!['x64', 'arm64'].includes(process.arch))
    throw new UserFacingError('Unsupported architecture.')
  const os = process.platform === 'win32' ? 'windows' : process.platform
  const arch = process.arch === 'x64' ? 'amd64' : process.arch
  const body = await fetchText(`${antigravityManifestBase}/${os}_${arch}.json`, signal)
  return z.object({ version: z.string().max(200) }).parse(JSON.parse(body)).version
}

/** Resolves an offered update, or null when the CLI is current, unknown, or installed some other way. */
export async function findProviderUpdate(
  id: HostedProviderId,
  executable: string,
  version: string,
  claudeConfigDirectory: string | null,
  signal: AbortSignal
): Promise<ProviderUpdate | null> {
  const method = installMethod(id, executable)
  if (!method) return null
  try {
    const latest =
      method.kind === 'claude-native'
        ? await claudeLatest(claudeConfigDirectory, signal)
        : method.kind === 'antigravity-native'
          ? await antigravityLatest(signal)
          : await npmLatest(id, signal)
    if (!isNewerRelease(version, latest)) return null
    return { latest, ...(await updateCommand(id, method, executable)) }
  } catch {
    // Offline or an unexpected registry reply: offer nothing rather than a wrong update.
    return null
  }
}

export function installProviderUpdate(
  update: ProviderUpdate,
  env: NodeJS.ProcessEnv
): Promise<void> {
  const options = { env, cwd: homedir(), timeout: installTimeoutMs, windowsHide: true }
  return new Promise((resolve, reject) => {
    const done = (error: Error | null): void => (error ? reject(error) : resolve())
    if (update.file) execFile(update.file, update.args ?? [], options, done)
    else exec(update.command, options, done)
  })
}
