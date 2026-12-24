import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

interface BundleBudget {
  maxBytes: number
  targetBytes: number
  targetIssue: string
}

interface BundleResult {
  artifact: string
  status: 'OK' | 'OVER BUDGET' | 'MISSING'
  actualBytes: number | null
  maxBytes: number
  targetBytes: number
  targetIssue: string
}

const rootDir = resolve(import.meta.dirname, '../..')
const outDir = join(rootDir, 'out')
const budgetsPath = join(rootDir, 'perf-budgets.json')
const jsonMode = process.argv.includes('--json')

function findMatchingFile(dir: string, prefix: string, suffix: string): string | null {
  if (!existsSync(dir)) return null
  const matches = readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && name.endsWith(suffix))
    .map((name) => join(dir, name))
  if (matches.length === 0) return null
  return matches.sort((a, b) => statSync(b).size - statSync(a).size)[0]
}

function formatKB(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`
}

if (!existsSync(outDir)) {
  console.error('Missing out/ build artifacts. Run `pnpm build` before checking bundle budgets.')
  process.exit(1)
}

const budgets = (
  JSON.parse(readFileSync(budgetsPath, 'utf8')) as { bundles: Record<string, BundleBudget> }
).bundles
const assetsDir = join(outDir, 'renderer', 'assets')

/** The entry script and its static imports, which Vite lists as module preloads. */
function findStartupScripts(): string[] {
  const page = join(outDir, 'renderer', 'index.html')
  if (!existsSync(page)) return []
  return [...readFileSync(page, 'utf8').matchAll(/(?:src|href)="\.\/assets\/([^"]+\.js)"/g)].map(
    ([, name]) => join(assetsDir, name)
  )
}

const artifacts: Record<string, string | string[] | null> = {
  rendererEntryJs: findMatchingFile(assetsDir, 'index-', '.js'),
  rendererStartupJs: findStartupScripts(),
  rendererEntryCss: findMatchingFile(assetsDir, 'index-', '.css'),
  preloadJs: join(outDir, 'preload', 'index.js'),
  mainJs: join(outDir, 'main', 'index.js'),
  persistenceWorkerJs: join(outDir, 'main', 'persistence-worker.js')
}

const results: BundleResult[] = []
let failed = false

for (const [key, budget] of Object.entries(budgets)) {
  const files = [artifacts[key] ?? []].flat()
  if (!files.length || !files.every((file) => existsSync(file))) {
    failed = true
    results.push({
      artifact: key,
      status: 'MISSING',
      actualBytes: null,
      maxBytes: budget.maxBytes,
      targetBytes: budget.targetBytes,
      targetIssue: budget.targetIssue
    })
    continue
  }
  const actualBytes = files.reduce((sum, file) => sum + statSync(file).size, 0)
  const ok = actualBytes <= budget.maxBytes
  if (!ok) failed = true
  results.push({
    artifact: key,
    status: ok ? 'OK' : 'OVER BUDGET',
    actualBytes,
    maxBytes: budget.maxBytes,
    targetBytes: budget.targetBytes,
    targetIssue: budget.targetIssue
  })
}

const rendererJsChunks = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((name) => name.endsWith('.js'))
  : []
const totalRendererJsBytes = rendererJsChunks.reduce(
  (sum, name) => sum + statSync(join(assetsDir, name)).size,
  0
)

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        passed: !failed,
        rendererJsChunkCount: rendererJsChunks.length,
        totalRendererJsBytes,
        results
      },
      null,
      2
    )
  )
} else {
  console.log('Bundle size budget check:')
  for (const row of results) {
    const actual = row.actualBytes === null ? 'MISSING' : formatKB(row.actualBytes)
    const max = formatKB(row.maxBytes)
    const target = formatKB(row.targetBytes)
    console.log(
      `  [${row.status.padEnd(11)}] ${row.artifact.padEnd(20)} ${actual.padStart(10)} / ${max.padStart(10)} (target ${target} via ${row.targetIssue})`
    )
  }
  console.log(
    `  Renderer JS chunks: ${rendererJsChunks.length} file(s), total ${formatKB(totalRendererJsBytes)}`
  )
  if (failed) {
    console.error(
      '\nFAIL: One or more bundle artifacts exceeded their size budget in perf-budgets.json.'
    )
  }
}

process.exit(failed ? 1 : 0)
