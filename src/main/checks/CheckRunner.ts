import { spawn } from 'node:child_process'
import type { CheckResult, ProjectCheck } from '../../shared/checks.ts'

const timeoutMilliseconds = 10 * 60 * 1000
const outputLimit = 1_000_000

export class CheckRunner {
  async run(check: ProjectCheck, workingDirectory: string): Promise<CheckResult> {
    const startedAt = new Date().toISOString()
    const command =
      process.platform === 'win32' ? windowsScript(check.script) : `set -e\n${check.script}`
    const child = spawn(command, {
      cwd: workingDirectory,
      shell: process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh',
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    child.stdout.on('data', (data: Buffer) => {
      stdout = appendOutput(stdout, data.toString())
    })
    child.stderr.on('data', (data: Buffer) => {
      stderr = appendOutput(stderr, data.toString())
    })
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMilliseconds)
    const { code, signal, error } = await new Promise<{
      code: number | null
      signal: NodeJS.Signals | null
      error?: Error
    }>((resolve) => {
      child.once('error', (error) => resolve({ code: null, signal: null, error }))
      child.once('close', (code, signal) => resolve({ code, signal }))
    }).finally(() => clearTimeout(timer))
    if (error) stderr = appendOutput(stderr, error.message)
    const outcome = timedOut
      ? 'timeout'
      : signal || code === 130 || code === 143
        ? 'cancelled'
        : code === 0
          ? 'pass'
          : 'fail'
    return {
      checkId: check.id,
      name: check.name,
      command: check.script,
      workingDirectory,
      startedAt,
      finishedAt: new Date().toISOString(),
      exitCode: code,
      stdout: redactSecrets(stdout),
      stderr: redactSecrets(stderr),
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

function appendOutput(current: string, addition: string): string {
  return (current + addition).slice(-outputLimit)
}

function redactSecrets(output: string): string {
  return Object.values(process.env)
    .filter((value): value is string => Boolean(value && value.length >= 8))
    .reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), output)
}
