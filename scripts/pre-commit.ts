import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { isDocsOnlyChange } from './affected-tests.ts'
import { gitRaw, parseNullSeparatedPaths, reportAndCheck, runPnpm } from './hook-utils.ts'

export type PreCommitPlan =
  { kind: 'docs-only'; files: string[]; existingFiles: string[] } | { kind: 'full'; reason: string }

export function detectStagedFiles(rootDir: string): string[] | null {
  const output = gitRaw(rootDir, ['diff', '--cached', '--name-only', '--no-renames', '-z'])
  if (output === null) return null
  return [...new Set(parseNullSeparatedPaths(output))].sort()
}

export function planPreCommit(rootDir: string): PreCommitPlan {
  if (process.env.CUBIT_FULL_COMMIT_CHECK === '1') {
    return { kind: 'full', reason: 'CUBIT_FULL_COMMIT_CHECK=1 set' }
  }

  const stagedFiles = detectStagedFiles(rootDir)
  if (stagedFiles === null) {
    return { kind: 'full', reason: 'could not determine staged files safely' }
  }
  if (stagedFiles.length === 0) {
    return { kind: 'full', reason: 'no staged files detected' }
  }

  if (isDocsOnlyChange(stagedFiles)) {
    const existingFiles = stagedFiles.filter((file) => existsSync(resolve(rootDir, file)))
    return { kind: 'docs-only', files: stagedFiles, existingFiles }
  }

  return {
    kind: 'full',
    reason: `${stagedFiles.length} staged file(s) include non-documentation changes`
  }
}

async function main(): Promise<void> {
  const startedAt = performance.now()
  const rootDir = process.cwd()
  const plan = planPreCommit(rootDir)

  if (plan.kind === 'docs-only') {
    if (plan.existingFiles.length === 0) {
      console.log(
        `[pre-commit] Docs-only staged changes (${plan.files.length} deleted file(s)); skipping lint, typecheck, and formatting.`
      )
      return
    }
    console.log(
      `[pre-commit] Docs-only staged changes (${plan.files.length} file(s)); checking affected file formatting only (skipping lint and typecheck).`
    )
    reportAndCheck('pre-commit', [
      await runPnpm(rootDir, 'prettier', [
        'exec',
        'prettier',
        '--check',
        '--ignore-unknown',
        '--',
        ...plan.existingFiles
      ])
    ])
    console.log(`[pre-commit] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
    return
  }

  console.log(`[pre-commit] Running pnpm check-fast (${plan.reason}).`)
  reportAndCheck('pre-commit', [await runPnpm(rootDir, 'check-fast', ['run', 'check-fast'])])
  console.log(`[pre-commit] Passed in ${((performance.now() - startedAt) / 1000).toFixed(2)}s.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main()
}
