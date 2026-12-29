import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import {
  collectAffectedTests,
  isDocsOnlyChange,
  needsReactCompilerCheck
} from './affected-tests.ts'
import {
  type CommandResult,
  gitRaw,
  gitTrimmed,
  parseNullSeparatedPaths,
  reportAndCheck,
  runPnpm,
  runProcess
} from './hook-utils.ts'

const ZERO_SHA = '0000000000000000000000000000000000000000'

export type PushChangeDetection =
  | { status: 'ok'; files: string[] }
  | { status: 'delete-only' }
  | { status: 'fallback'; reason: string }

function readPushStdin(fromGitHook: boolean): Promise<string> {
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

function diffFiles(rootDir: string, range: string): string[] | null {
  const output = gitRaw(rootDir, ['diff', '--name-only', '--no-renames', '-z', range])
  if (output === null) return null
  return parseNullSeparatedPaths(output)
}

function diffTreeFiles(rootDir: string, commitSha: string): string[] | null {
  const output = gitRaw(rootDir, [
    'diff-tree',
    '--no-commit-id',
    '--name-only',
    '--no-renames',
    '--root',
    '-r',
    '-z',
    commitSha
  ])
  if (output === null) return null
  return parseNullSeparatedPaths(output)
}

function defaultBaseRef(rootDir: string): string | null {
  for (const candidate of ['@{u}', 'origin/dev', 'origin/main', 'dev', 'main']) {
    if (gitTrimmed(rootDir, ['rev-parse', '--verify', '--quiet', candidate])) return candidate
  }
  return null
}

export function detectPushChanges(
  rootDir: string,
  options: { fromGitHook: boolean; stdin: string }
): PushChangeDetection {
  const changed = new Set<string>()

  if (options.fromGitHook) {
    const lines = options.stdin
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)

    if (lines.length === 0) {
      return {
        status: 'fallback',
        reason: 'could not read pushed refs from hook stdin'
      }
    }

    let sawNonDeleteRef = false
    for (const line of lines) {
      const parts = line.split(/\s+/)
      if (parts.length < 4) {
        return {
          status: 'fallback',
          reason: `malformed push ref update: "${line}"`
        }
      }
      const [, localSha, , remoteSha] = parts
      if (localSha === ZERO_SHA) continue
      sawNonDeleteRef = true

      if (
        remoteSha !== ZERO_SHA &&
        gitRaw(rootDir, ['cat-file', '-e', `${remoteSha}^{commit}`]) !== null
      ) {
        const files = diffFiles(rootDir, `${remoteSha}..${localSha}`)
        if (files === null) {
          return {
            status: 'fallback',
            reason: `could not diff ${remoteSha}..${localSha}`
          }
        }
        for (const file of files) changed.add(file)
        continue
      }

      const base = defaultBaseRef(rootDir)
      const mergeBase = base ? gitTrimmed(rootDir, ['merge-base', base, localSha]) : null
      if (mergeBase) {
        const files = diffFiles(rootDir, `${mergeBase}..${localSha}`)
        if (files === null) {
          return {
            status: 'fallback',
            reason: `could not diff ${mergeBase}..${localSha}`
          }
        }
        for (const file of files) changed.add(file)
      } else {
        const commitCount = gitTrimmed(rootDir, ['rev-list', '--count', localSha])
        if (commitCount !== '1') {
          return {
            status: 'fallback',
            reason: `could not determine base ref for push to ${localSha}`
          }
        }
        const files = diffTreeFiles(rootDir, localSha)
        if (files === null) {
          return {
            status: 'fallback',
            reason: `could not inspect commit ${localSha}`
          }
        }
        for (const file of files) changed.add(file)
      }
    }

    if (!sawNonDeleteRef) return { status: 'delete-only' }
    return { status: 'ok', files: [...changed].sort() }
  }

  // Manual invocation (e.g. `pnpm check:push`) without Git stdin.
  const base = defaultBaseRef(rootDir)
  let resolvedRange = false
  if (base) {
    const mergeBase = gitTrimmed(rootDir, ['merge-base', base, 'HEAD'])
    if (mergeBase) {
      const files = diffFiles(rootDir, `${mergeBase}..HEAD`)
      if (files !== null) {
        resolvedRange = true
        for (const file of files) changed.add(file)
      }
    }
  }
  if (!resolvedRange || changed.size === 0) {
    const files = diffFiles(rootDir, 'HEAD~1..HEAD')
    if (files !== null) {
      resolvedRange = true
      for (const file of files) changed.add(file)
    }
  }
  if (!resolvedRange) {
    return { status: 'fallback', reason: 'could not determine changed files from Git history' }
  }
  return { status: 'ok', files: [...changed].sort() }
}

async function main(): Promise<void> {
  const startedAt = performance.now()
  const rootDir = process.cwd()
  const fromGitHook = process.argv.includes('--from-git-hook')

  if (process.env.CUBIT_FULL_PUSH_CHECK === '1') {
    console.log('[pre-push] CUBIT_FULL_PUSH_CHECK=1 set; running full pnpm check.')
    reportAndCheck('pre-push', [await runPnpm(rootDir, 'check', ['run', 'check'])])
    return
  }

  const stdin = await readPushStdin(fromGitHook)
  const detection = detectPushChanges(rootDir, { fromGitHook, stdin })
  if (detection.status === 'delete-only') {
    console.log('[pre-push] Branch deletion push; skipping checks.')
    return
  }
  if (detection.status === 'fallback') {
    console.log(`[pre-push] Falling back to full pnpm check (${detection.reason}).`)
    reportAndCheck('pre-push', [await runPnpm(rootDir, 'check', ['run', 'check'])])
    console.log(`[pre-push] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
    return
  }

  const changedFiles = detection.files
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
      reportAndCheck('pre-push', [
        await runPnpm(rootDir, 'prettier', [
          'exec',
          'prettier',
          '--check',
          '--ignore-unknown',
          '--',
          ...existing
        ])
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
    runPnpm(rootDir, 'format:check', ['run', 'format:check']),
    runPnpm(rootDir, 'lint', ['run', 'lint']),
    runPnpm(rootDir, 'typecheck', ['run', 'typecheck'])
  ]
  if (checkCompiler) staticTasks.push(runPnpm(rootDir, 'perf:compiler', ['run', 'perf:compiler']))

  reportAndCheck('pre-push', await Promise.all(staticTasks))

  const testTasks: Promise<CommandResult>[] = []
  if (plan.nodeTests.length > 0) {
    testTasks.push(
      runProcess(rootDir, `node:test (${plan.nodeTests.length} file(s))`, process.execPath, [
        '--require',
        './tests/support/canonicalTemp.cjs',
        '--test',
        ...plan.nodeTests
      ])
    )
  }
  if (plan.jestSuites.length > 0) {
    testTasks.push(
      runPnpm(rootDir, `jest (${plan.jestSuites.length} suite(s))`, [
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
    reportAndCheck('pre-push', await Promise.all(testTasks))
  }

  console.log(`[pre-push] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main()
}
