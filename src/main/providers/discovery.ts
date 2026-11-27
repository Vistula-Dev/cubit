import { access, readFile, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import type { ProviderId } from '../../shared/providers.ts'

export function expandPath(value: string): string {
  return value === '~' ? homedir() : /^~[/\\]/.test(value) ? join(homedir(), value.slice(2)) : value
}

function codexNpmBinaries(directory: string): string[] {
  const target = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const platform = `${target}-pc-windows-msvc`
  const packageRoot = join(directory, 'node_modules', '@openai', 'codex')
  return [
    join(
      packageRoot,
      'node_modules',
      '@openai',
      `codex-win32-${process.arch}`,
      'vendor',
      platform,
      'bin',
      'codex.exe'
    ),
    join(
      packageRoot,
      'node_modules',
      '@openai',
      `codex-win32-${process.arch}`,
      'vendor',
      platform,
      'codex',
      'codex.exe'
    ),
    join(packageRoot, 'vendor', platform, 'codex', 'codex.exe')
  ]
}

// npm and pnpm install OpenCode on Windows as a `.cmd` shim that names the real executable.
export async function openCodeShimBinaries(shim: string): Promise<string[]> {
  const source = await readFile(shim, 'utf8').catch(() => '')
  const target = source.match(/"%(?:~dp0|dp0%)\\?([^"%]+\.exe)"/i)?.[1]
  return [
    ...(target ? [resolve(dirname(shim), target.replaceAll('\\', '/'))] : []),
    join(dirname(shim), 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')
  ]
}

export async function discoverExecutable(
  id: ProviderId,
  configured: string
): Promise<string | null> {
  const windows = process.platform === 'win32'
  const candidate = expandPath(configured)
  const executable = id === 'lmstudio' ? 'lms' : id
  const directories = (process.env.PATH ?? '').split(delimiter).filter((path) => isAbsolute(path))
  if (windows) {
    if (process.env.APPDATA) directories.push(join(process.env.APPDATA, 'npm'))
    if (process.env.LOCALAPPDATA)
      directories.push(join(process.env.LOCALAPPDATA, 'Programs', 'Ollama'))
    directories.push(join(homedir(), '.lmstudio', 'bin'))
    // The native Claude Code installer.
    directories.push(join(homedir(), '.local', 'bin'))
  } else
    directories.push(
      join(homedir(), '.local', 'bin'),
      join(homedir(), '.lmstudio', 'bin'),
      // The OpenCode install script.
      join(homedir(), '.opencode', 'bin'),
      '/usr/local/bin',
      '/opt/homebrew/bin'
    )
  const candidates = configured
    ? [
        candidate,
        ...(windows && id === 'codex' && /codex\.(cmd|ps1)$/i.test(candidate)
          ? codexNpmBinaries(dirname(candidate))
          : []),
        ...(windows && id === 'opencode' && /\.cmd$/i.test(candidate)
          ? await openCodeShimBinaries(candidate)
          : [])
      ]
    : (
        await Promise.all(
          directories.map(async (directory) => [
            join(directory, windows ? `${executable}.exe` : executable),
            ...(windows && id === 'codex' ? codexNpmBinaries(directory) : []),
            ...(windows && id === 'opencode'
              ? await openCodeShimBinaries(join(directory, 'opencode.cmd'))
              : [])
          ])
        )
      ).flat()
  for (const file of candidates) {
    if (!isAbsolute(file) || (windows && !file.toLowerCase().endsWith('.exe'))) continue
    try {
      if (!(await stat(file)).isFile()) continue
      await access(file, windows ? constants.F_OK : constants.X_OK)
      return await realpath(file)
    } catch {
      /* Continue through known installation locations. */
    }
  }
  return null
}

// Only OS/runtime essentials are inherited; unrelated application credentials stay in main.
export function providerEnvironment(): NodeJS.ProcessEnv {
  const allowed =
    /^(path|pathext|systemroot|windir|comspec|home|userprofile|appdata|localappdata|programdata|temp|tmp|lang|lc_.*|xdg_.*|dbus_session_bus_address|display|wayland_display|ssl_cert_file|ssl_cert_dir|codex_ca_certificate)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.test(name)))
}

// Claude Code additionally reads its own Anthropic API and gateway configuration.
export function claudeCodeEnvironment(configDirectory: string | null): NodeJS.ProcessEnv {
  return {
    ...providerEnvironment(),
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) =>
        /^(anthropic_.*|claude_code_git_bash_path)$/i.test(name)
      )
    ),
    ...(configDirectory ? { CLAUDE_CONFIG_DIR: configDirectory } : {})
  }
}
