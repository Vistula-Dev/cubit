import { BoundedTextBuffer } from '../BoundedTextBuffer.ts'
import { errorCode } from '../errorCode.ts'
import { join } from 'node:path'
import { execFile, spawn } from 'node:child_process'
import {
  checkTimeoutMinutes,
  type CheckResult,
  type ProjectCheck
} from '../../shared/workItems/checks.ts'

const timeoutMilliseconds = checkTimeoutMinutes * 60_000
const outputLimit = 1_000_000
const nonSecretEnvNames = new Set([
  'COLORTERM',
  'COMMONPROGRAMFILES',
  'COMMONPROGRAMFILES(X86)',
  'COMSPEC',
  'EDITOR',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'NODE_ENV',
  'OLDPWD',
  'OS',
  'PAGER',
  'PATH',
  'PATHEXT',
  'PROCESSOR_ARCHITECTURE',
  'PROCESSOR_IDENTIFIER',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PSMODULEPATH',
  'PUBLIC',
  'PWD',
  'SHELL',
  'SHLVL',
  'SYSTEMDRIVE',
  'SYSTEMROOT',
  'TEMP',
  'TERM',
  'TMP',
  'TMPDIR',
  'TZ',
  'VISUAL',
  'WINDIR'
])

export class CheckRunner {
  async run(
    check: ProjectCheck,
    workingDirectory: string,
    signal?: AbortSignal
  ): Promise<CheckResult> {
    const startedAt = new Date().toISOString()
    if (signal?.aborted)
      return {
        checkId: check.id,
        name: check.name,
        command: check.script,
        workingDirectory,
        startedAt,
        finishedAt: startedAt,
        exitCode: null,
        stdout: '',
        stderr: 'Check cancelled.',
        outcome: 'cancelled'
      }
    const command =
      process.platform === 'win32' ? windowsScript(check.script) : `set -e\n${check.script}`
    const child = spawn(command, {
      cwd: workingDirectory,
      shell: process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh',
      detached: process.platform !== 'win32',
      windowsHide: true
    })
    const stdout = new BoundedTextBuffer(outputLimit)
    const stderr = new BoundedTextBuffer(outputLimit)
    let timedOut = false
    child.stdout.on('data', (data: Buffer) => {
      stdout.append(data.toString())
    })
    child.stderr.on('data', (data: Buffer) => {
      stderr.append(data.toString())
    })
    let cancelled = false
    const stop = (): void => {
      if (process.platform === 'win32' && child.pid)
        execFile(
          join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, timeout: 3000 },
          (error) => {
            if (error) child.kill()
          }
        )
      else if (child.pid) {
        try {
          // Descendants retain the output pipes even after the shell exits.
          process.kill(-child.pid, 'SIGKILL')
        } catch (error) {
          if (errorCode(error) !== 'ESRCH') throw error
        }
      }
    }
    const abort = (): void => {
      cancelled = true
      stop()
    }
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMilliseconds)
    const {
      code,
      signal: exitSignal,
      error
    } = await new Promise<{
      code: number | null
      signal: NodeJS.Signals | null
      error?: Error
    }>((resolve) => {
      child.once('error', (error) => resolve({ code: null, signal: null, error }))
      child.once('close', (code, signal) => resolve({ code, signal }))
    }).finally(() => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    })
    if (error) stderr.append(error.message)
    const outcome = timedOut
      ? 'timeout'
      : cancelled || exitSignal || code === 130 || code === 143
        ? 'cancelled'
        : code === 0
          ? 'pass'
          : 'fail'
    const pattern = compileSecretPattern(process.env)
    return {
      checkId: check.id,
      name: check.name,
      command: check.script,
      workingDirectory,
      startedAt,
      finishedAt: new Date().toISOString(),
      exitCode: code,
      stdout: redactWithPattern(stdout.toString(), pattern),
      stderr: redactWithPattern(stderr.toString(), pattern),
      outcome
    }
  }
}

function windowsScript(script: string): string {
  return script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' && ')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compileSecretPattern(env: NodeJS.ProcessEnv): RegExp | null {
  const uniqueSecrets = new Set<string>()
  for (const [name, value] of Object.entries(env)) {
    if (!value || value.length < 8) continue
    if (nonSecretEnvNames.has(name.toUpperCase())) continue
    uniqueSecrets.add(value)
  }
  if (uniqueSecrets.size === 0) return null
  const ordered = [...uniqueSecrets].sort((a, b) => b.length - a.length)
  return new RegExp(ordered.map(escapeRegExp).join('|'), 'g')
}

function redactWithPattern(output: string, pattern: RegExp | null): string {
  if (!output || !pattern) return output
  return output.replace(pattern, '[REDACTED]')
}

export function redactSecrets(output: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!output) return output
  return redactWithPattern(output, compileSecretPattern(env))
}
