import { execFileSync, spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { normalizeRepoPath } from './affected-tests.ts'

export interface CommandResult {
  label: string
  exitCode: number
  durationMs: number
  output: string
}

export function gitRaw(rootDir: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    })
  } catch {
    return null
  }
}

export function gitTrimmed(rootDir: string, args: string[]): string | null {
  const output = gitRaw(rootDir, args)
  return output === null ? null : output.trim()
}

export function parseNullSeparatedPaths(output: string): string[] {
  return output
    .split('\0')
    .filter((entry) => entry.length > 0)
    .map(normalizeRepoPath)
}

export function runProcess(
  rootDir: string,
  label: string,
  command: string,
  args: string[]
): Promise<CommandResult> {
  const startedAt = performance.now()
  return new Promise((resolveResult) => {
    const child = spawn(command, args, {
      cwd: rootDir,
      env: process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    const chunks: Buffer[] = []
    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', (error) => {
      resolveResult({
        label,
        exitCode: 1,
        durationMs: performance.now() - startedAt,
        output: `${Buffer.concat(chunks).toString('utf8')}\n${error.message}\n`
      })
    })
    child.on('close', (code) => {
      resolveResult({
        label,
        exitCode: code ?? 1,
        durationMs: performance.now() - startedAt,
        output: Buffer.concat(chunks).toString('utf8')
      })
    })
  })
}

export function runPnpm(
  rootDir: string,
  label: string,
  pnpmArgs: string[]
): Promise<CommandResult> {
  const npmExecPath = process.env.npm_execpath
  const useNodeExec = Boolean(npmExecPath) && /\.(?:c|m)?js$/i.test(npmExecPath ?? '')
  if (useNodeExec) return runProcess(rootDir, label, process.execPath, [npmExecPath!, ...pnpmArgs])
  if (process.platform === 'win32') {
    const quoted = pnpmArgs
      .map((arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg))
      .join(' ')
    return runProcess(rootDir, label, process.env.ComSpec ?? 'cmd.exe', [
      '/d',
      '/s',
      '/c',
      `pnpm ${quoted}`
    ])
  }
  return runProcess(rootDir, label, 'pnpm', pnpmArgs)
}

export function reportAndCheck(prefix: string, results: CommandResult[]): void {
  for (const result of results) {
    const status = result.exitCode === 0 ? 'PASS' : 'FAIL'
    console.log(
      `[${prefix}] [${status}] ${result.label} (${(result.durationMs / 1000).toFixed(2)}s)`
    )
    if (result.exitCode !== 0 && result.output.trim().length > 0) {
      process.stderr.write(result.output)
      if (!result.output.endsWith('\n')) process.stderr.write('\n')
    }
  }
  const failed = results.find((result) => result.exitCode !== 0)
  if (failed) process.exit(failed.exitCode)
}
