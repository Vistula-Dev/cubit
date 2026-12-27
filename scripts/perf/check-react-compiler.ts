import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import babel from '@babel/core'

interface CompilerBailout {
  file: string
  line: number | null
  reason: string
}

interface CompilerEvent {
  kind: string
  fnLoc?: { start?: { line?: number } }
  detail?: { loc?: { start?: { line?: number } }; reason?: string; description?: string }
}

interface PerfBudgets {
  reactCompiler?: {
    maxBailouts?: number
    targetIssue?: string
  }
}

interface FileCacheEntry {
  hash: string
  compiledCount: number
  bailouts: CompilerBailout[]
}

interface CompilerCache {
  version: string
  files: Record<string, FileCacheEntry>
}

const rootDir = resolve(import.meta.dirname, '../..')
const rendererSrcDir = join(rootDir, 'src', 'renderer', 'src')
const budgetsPath = join(rootDir, 'perf-budgets.json')
const cachePath = join(rootDir, 'node_modules', '.cache', 'react-compiler', 'cache.json')
const jsonMode = process.argv.includes('--json')
const noCache = process.argv.includes('--no-cache')

function readPackageVersion(packageName: string): string {
  const pkgPath = join(rootDir, 'node_modules', ...packageName.split('/'), 'package.json')
  if (!existsSync(pkgPath)) return 'unknown'
  const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string }
  return parsed.version ?? 'unknown'
}

function loadCache(version: string): Record<string, FileCacheEntry> {
  if (noCache || !existsSync(cachePath)) return {}
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8')) as CompilerCache
    if (parsed.version !== version || typeof parsed.files !== 'object' || !parsed.files) return {}
    return parsed.files
  } catch {
    return {}
  }
}

function saveCache(version: string, files: Record<string, FileCacheEntry>): void {
  if (noCache) return
  try {
    mkdirSync(dirname(cachePath), { recursive: true })
    writeFileSync(cachePath, JSON.stringify({ version, files }), 'utf8')
  } catch {
    // Cache writes are best-effort; never fail the check over cache I/O.
  }
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath))
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.d.ts')
    ) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8')) as PerfBudgets
const maxBailouts = budgets.reactCompiler?.maxBailouts ?? 0
const targetIssue = budgets.reactCompiler?.targetIssue ?? ''

const cacheVersion = `${readPackageVersion('@babel/core')}|${readPackageVersion('babel-plugin-react-compiler')}`
const previousCache = loadCache(cacheVersion)
const nextCache: Record<string, FileCacheEntry> = {}

const files = collectSourceFiles(rendererSrcDir)
let compiledCount = 0
let cacheHits = 0
const bailouts: CompilerBailout[] = []

for (const filePath of files) {
  const code = readFileSync(filePath, 'utf8')
  const relPath = relative(rootDir, filePath).replaceAll('\\', '/')
  const hash = createHash('sha256').update(code).digest('hex')
  const cached = previousCache[relPath]
  if (cached && cached.hash === hash) {
    cacheHits++
    compiledCount += cached.compiledCount
    bailouts.push(...cached.bailouts)
    nextCache[relPath] = cached
    continue
  }

  let fileCompiledCount = 0
  const fileBailouts: CompilerBailout[] = []
  babel.transformSync(code, {
    filename: filePath,
    babelrc: false,
    configFile: false,
    sourceMaps: false,
    parserOpts: {
      plugins: ['typescript', 'jsx']
    },
    plugins: [
      [
        'babel-plugin-react-compiler',
        {
          logger: {
            logEvent(_filename: string | null, event: CompilerEvent): void {
              if (event.kind === 'CompileSuccess') {
                fileCompiledCount++
              } else if (event.kind === 'CompileError') {
                const loc = event.fnLoc?.start ?? event.detail?.loc?.start
                fileBailouts.push({
                  file: relPath,
                  line: loc?.line ?? null,
                  reason: event.detail?.reason ?? event.detail?.description ?? 'CompileError'
                })
              }
            }
          }
        }
      ]
    ]
  })

  compiledCount += fileCompiledCount
  bailouts.push(...fileBailouts)
  nextCache[relPath] = { hash, compiledCount: fileCompiledCount, bailouts: fileBailouts }
}

saveCache(cacheVersion, nextCache)

const passed = bailouts.length <= maxBailouts

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        passed,
        filesScanned: files.length,
        cacheHits,
        compiledFunctions: compiledCount,
        bailoutCount: bailouts.length,
        maxBailouts,
        targetIssue,
        bailouts
      },
      null,
      2
    )
  )
} else {
  console.log(
    `React Compiler check: ${compiledCount} compiled across ${files.length} files (${cacheHits} cached), ${bailouts.length} bailout(s) (budget: <= ${maxBailouts}${targetIssue ? `, target 0 in ${targetIssue}` : ''})`
  )
  if (bailouts.length > 0) {
    for (const item of bailouts) {
      const location = item.line ? `${item.file}:${item.line}` : item.file
      console.log(`  - ${location}: ${item.reason}`)
    }
  }
  if (!passed) {
    console.error(
      `\nFAIL: React Compiler bailouts (${bailouts.length}) exceeded budget (${maxBailouts}). Fix the new bailout(s) before merging.`
    )
  } else if (bailouts.length < maxBailouts) {
    console.log(
      `\nNOTE: Bailouts dropped below budget (${bailouts.length} < ${maxBailouts}). Tighten reactCompiler.maxBailouts in perf-budgets.json!`
    )
  }
}

process.exit(passed ? 0 : 1)
