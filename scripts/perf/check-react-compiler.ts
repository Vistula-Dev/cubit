import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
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

const rootDir = resolve(import.meta.dirname, '../..')
const rendererSrcDir = join(rootDir, 'src', 'renderer', 'src')
const budgetsPath = join(rootDir, 'perf-budgets.json')
const jsonMode = process.argv.includes('--json')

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

const files = collectSourceFiles(rendererSrcDir)
let compiledCount = 0
const bailouts: CompilerBailout[] = []

for (const filePath of files) {
  const code = readFileSync(filePath, 'utf8')
  const relPath = relative(rootDir, filePath).replaceAll('\\', '/')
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
                compiledCount++
              } else if (event.kind === 'CompileError') {
                const loc = event.fnLoc?.start ?? event.detail?.loc?.start
                bailouts.push({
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
}

const passed = bailouts.length <= maxBailouts

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        passed,
        filesScanned: files.length,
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
    `React Compiler check: ${compiledCount} compiled across ${files.length} files, ${bailouts.length} bailout(s) (budget: <= ${maxBailouts}${targetIssue ? `, target 0 in ${targetIssue}` : ''})`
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
