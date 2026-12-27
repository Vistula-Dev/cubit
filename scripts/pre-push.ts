import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import {
  collectAffectedTests,
  isDocsOnlyChange,
  needsReactCompilerCheck,
  normalizeRepoPath
} from './affected-tests.ts'

const ZERO_SHA = '0000000000000000000000000000000000000000'
const rootDir = process.cwd()
const fromGitHook = process.argv.includes('--from-git-hook')

interface CommandResult {
  label: string
  exitCode: number
  durationMs: number
  output: string
}

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    }).trim()
  } catch {
    return null
  }
}

function readPushStdin(): Promise<string> {
  if (!fromGitHook || process.stdin.isTTY) return Promise.resolve('')
  return new Promise((resolveStdin) => {
    const chunks: Buffer[] = []
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      process.stdin.removeListener('data', onData)
      process.stdin.removeListener('end', finish)
      process.stdin.removeListener('error', finish)
      process.stdin.pause()
      resolveStdin(Buffer.concat(chunks).toString('utf8').trim())
    }
    const onData = (chunk: Buffer): void => {
      chunks.push(chunk)
    }
    const timer = setTimeout(finish, 250)
    timer.unref()
    process.stdin.on('data', onData)
    process.stdin.once('end', finish)
    process.stdin.once('error', finish)
    process.stdin.resume()
  })
}

function diffFiles(range: string): string[] {
  const output = git(['diff', '--name-only', range])
  if (!output) return []
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(normalizeRepoPath)
}

function defaultBaseRef(): string | null {
  for (const candidate of ['@{u}', 'origin/dev', 'origin/main', 'dev', 'main']) {
    if (git(['rev-parse', '--verify', '--quiet', candidate])) return candidate
  }
  return null
}

async function detectChangedFiles(): Promise<{ files: string[]; deleteOnlyPush: boolean }> {
  const stdin = await readPushStdin()
  const changed = new Set<string>()
  let sawPushRef = false
  let sawNonDeleteRef = false

  if (stdin) {
    for (const line of stdin.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/)
      if (parts.length < 4) continue
      sawPushRef = true
      const [, localSha, , remoteSha] = parts
      if (localSha === ZERO_SHA) continue
      sawNonDeleteRef = true

      if (remoteSha !== ZERO_SHA && git(['cat-file', '-e', `${remoteSha}^{commit}`]) !== null) {
        for (const file of diffFiles(`${remoteSha}..${localSha}`)) changed.add(file)
        continue
      }

      const base = defaultBaseRef()
      const mergeBase = base ? git(['merge-base', base, localSha]) : null
      if (mergeBase) {
        for (const file of diffFiles(`${mergeBase}..${localSha}`)) changed.add(file)
      } else {
        const output = git(['diff-tree', '--no-commit-id', '--name-only', '-r', localSha])
        if (output) {
          for (const file of output.split(/\r?\n/).filter(Boolean))
            changed.add(normalizeRepoPath(file))
        }
      }
    }
    if (sawPushRef && !sawNonDeleteRef) return { files: [], deleteOnlyPush: true }
    return { files: [...changed].sort(), deleteOnlyPush: false }
  }

  // Manual invocation (e.g. `pnpm check:push`) without Git stdin.
  const base = defaultBaseRef()
  if (base) {
    const mergeBase = git(['merge-base', base, 'HEAD'])
    if (mergeBase) {
      for (const file of diffFiles(`${mergeBase}..HEAD`)) changed.add(file)
    }
  }
  if (changed.size === 0) {
    for (const file of diffFiles('HEAD~1..HEAD')) changed.add(file)
  }
  return { files: [...changed].sort(), deleteOnlyPush: false }
}

function runProcess(label: string, command: string, args: string[]): Promise<CommandResult> {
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

function runPnpm(label: string, pnpmArgs: string[]): Promise<CommandResult> {
  const npmExecPath = process.env.npm_execpath
  const useNodeExec = Boolean(npmExecPath) && /\.(?:c|m)?js$/i.test(npmExecPath ?? '')
  if (useNodeExec) return runProcess(label, process.execPath, [npmExecPath!, ...pnpmArgs])
  if (process.platform === 'win32') {
    const quoted = pnpmArgs.map((arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg}"` : arg)).join(' ')
    return runProcess(label, process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `pnpm ${quoted}`])
  }
  return runProcess(label, 'pnpm', pnpmArgs)
}

function reportAndCheck(results: CommandResult[]): void {
  for (const result of results) {
    const status = result.exitCode === 0 ? 'PASS' : 'FAIL'
    console.log(
      `[pre-push] [${status}] ${result.label} (${(result.durationMs / 1000).toFixed(2)}s)`
    )
    if (result.exitCode !== 0 && result.output.trim().length > 0) {
      process.stderr.write(result.output)
      if (!result.output.endsWith('\n')) process.stderr.write('\n')
    }
  }
  const failed = results.find((result) => result.exitCode !== 0)
  if (failed) process.exit(failed.exitCode)
}

async function main(): Promise<void> {
  const startedAt = performance.now()

  if (process.env.CUBIT_FULL_PUSH_CHECK === '1') {
    console.log('[pre-push] CUBIT_FULL_PUSH_CHECK=1 set; running full pnpm check.')
    reportAndCheck([await runPnpm('check', ['run', 'check'])])
    return
  }

  const { files: changedFiles, deleteOnlyPush } = await detectChangedFiles()
  if (deleteOnlyPush) {
    console.log('[pre-push] Branch deletion push; skipping checks.')
    return
  }
  if (changedFiles.length === 0) {
    console.log('[pre-push] No new file changes to verify; skipping checks.')
    return
  }

  if (isDocsOnlyChange(changedFiles)) {
    const existing = changedFiles.filter((file) => existsSync(resolve(rootDir, file)))
    console.log(
      `[pre-push] Docs-only changes (${changedFiles.length} file(s)); checking formatting only (CI validates PRs).`
    )
    if (existing.length > 0) {
      reportAndCheck([
        await runPnpm('prettier', ['exec', 'prettier', '--check', '--ignore-unknown', ...existing])
      ])
    }
    console.log(`[pre-push] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
    return
  }

  const plan = collectAffectedTests(rootDir, changedFiles)
  const checkCompiler = needsReactCompilerCheck(changedFiles)

  console.log(
    `[pre-push] Checking ${changedFiles.length} changed file(s): static checks${checkCompiler ? ' + perf:compiler' : ''}, ${plan.nodeTests.length} node test file(s), ${plan.jestSuites.length} Jest suite(s).`
  )
  if (plan.truncatedNodeCount > 0 || plan.truncatedJestCount > 0) {
    console.log(
      `[pre-push] Capped push tests to closest affected suites (deferred ${plan.truncatedNodeCount} node test(s) and ${plan.truncatedJestCount} Jest suite(s) to CI). Set CUBIT_FULL_PUSH_CHECK=1 for full local check.`
    )
  } else if (plan.nodeTests.length === 0 && plan.jestSuites.length === 0) {
    console.log('[pre-push] No directly affected unit tests found; CI will run the full suite.')
  }

  const staticTasks: Promise<CommandResult>[] = [
    runPnpm('format:check', ['run', 'format:check']),
    runPnpm('lint', ['run', 'lint']),
    runPnpm('typecheck', ['run', 'typecheck'])
  ]
  if (checkCompiler) staticTasks.push(runPnpm('perf:compiler', ['run', 'perf:compiler']))

  reportAndCheck(await Promise.all(staticTasks))

  const testTasks: Promise<CommandResult>[] = []
  if (plan.nodeTests.length > 0) {
    testTasks.push(
      runProcess(`node:test (${plan.nodeTests.length} file(s))`, process.execPath, [
        '--require',
        './tests/support/canonicalTemp.cjs',
        '--test',
        ...plan.nodeTests
      ])
    )
  }
  if (plan.jestSuites.length > 0) {
    testTasks.push(
      runPnpm(`jest (${plan.jestSuites.length} suite(s))`, [
        'exec',
        'jest',
        '--maxWorkers=50%',
        '--passWithNoTests',
        '--runTestsByPath',
        ...plan.jestSuites
      ])
    )
  }

  if (testTasks.length > 0) {
    reportAndCheck(await Promise.all(testTasks))
  }

  console.log(`[pre-push] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
}

void main()
