import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'

export interface AffectedTestsLimits {
  maxNodeTests?: number
  maxJestSuites?: number
}

export interface AffectedTestsPlan {
  nodeTests: string[]
  jestSuites: string[]
  totalAffectedNodeTests: number
  totalAffectedJestSuites: number
  truncatedNodeCount: number
  truncatedJestCount: number
  broadChange: boolean
}

const DEFAULT_MAX_NODE_TESTS = 12
const DEFAULT_MAX_JEST_SUITES = 4

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'])
const RESOLVE_CANDIDATES = [
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.mjs',
  '/index.cjs'
]

const SPECIFIER_PATTERNS = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g
]

const DOCS_ONLY_PATTERNS = [
  /^docs\//i,
  /\.md$/i,
  /^LICENSE/i,
  /^\.editorconfig$/i,
  /^\.gitignore$/i,
  /^\.prettierignore$/i,
  /^\.vscode\//i,
  /^\.idea\//i
]

const BROAD_CONFIG_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'jest.config.cjs',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
  'tsconfig.test.json',
  'electron.vite.config.ts',
  'tests/jest-transform.cjs',
  'tests/support/canonicalTemp.cjs'
])

export function normalizeRepoPath(filePath: string): string {
  return filePath.replaceAll('\\', '/').replace(/^\.\//, '')
}

export function isDocsOnlyChange(changedFiles: string[]): boolean {
  if (changedFiles.length === 0) return false
  return changedFiles.every((raw) => {
    const normalized = normalizeRepoPath(raw)
    return DOCS_ONLY_PATTERNS.some((pattern) => pattern.test(normalized))
  })
}

export function isBroadConfigChange(changedFiles: string[]): boolean {
  return changedFiles.some((raw) => BROAD_CONFIG_FILES.has(normalizeRepoPath(raw)))
}

export function needsReactCompilerCheck(changedFiles: string[]): boolean {
  return changedFiles.some((raw) => {
    const file = normalizeRepoPath(raw)
    return (
      file.startsWith('src/renderer/') ||
      file === 'perf-budgets.json' ||
      file === 'scripts/perf/check-react-compiler.ts' ||
      file === 'electron.vite.config.ts' ||
      file === 'package.json' ||
      file === 'pnpm-lock.yaml'
    )
  })
}

function collectCodeFiles(rootDir: string, subdirs: string[]): string[] {
  const results: string[] = []
  const visit = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'out') continue
        visit(fullPath)
      } else if (entry.isFile() && CODE_EXTENSIONS.has(extname(entry.name))) {
        results.push(normalizeRepoPath(relative(rootDir, fullPath)))
      }
    }
  }
  for (const subdir of subdirs) visit(join(rootDir, subdir))
  return results.sort()
}

function extractRelativeSpecifiers(source: string): string[] {
  const specifiers: string[] = []
  for (const pattern of SPECIFIER_PATTERNS) {
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(source)) !== null) {
      const specifier = match[1]
      if (specifier.startsWith('.')) specifiers.push(specifier)
    }
  }
  return specifiers
}

function resolveImportTarget(
  rootDir: string,
  fromRelPath: string,
  specifier: string,
  knownFiles: Set<string>
): string | null {
  const fromDir = dirname(resolve(rootDir, fromRelPath))
  const stripped = specifier.replace(/[?#].*$/, '')
  const basePath = resolve(fromDir, stripped)
  const candidates: string[] = []

  // Handle TypeScript ESM imports written with .js pointing to .ts/.tsx source files.
  if (stripped.endsWith('.js') || stripped.endsWith('.mjs') || stripped.endsWith('.cjs')) {
    const withoutExt = basePath.slice(0, -extname(basePath).length)
    candidates.push(basePath, `${withoutExt}.ts`, `${withoutExt}.tsx`, `${withoutExt}.mts`)
  } else {
    for (const suffix of RESOLVE_CANDIDATES) candidates.push(`${basePath}${suffix}`)
  }

  for (const candidate of candidates) {
    const rel = normalizeRepoPath(relative(rootDir, candidate))
    if (knownFiles.has(rel)) return rel
  }
  return null
}

function isNodeTestFile(file: string): boolean {
  return file.startsWith('tests/') && file.endsWith('.test.ts')
}

function isJestSuiteFile(file: string): boolean {
  return file.startsWith('tests/') && file.endsWith('.jest.ts')
}

export function collectAffectedTests(
  rootDir: string,
  changedFiles: string[],
  limits: AffectedTestsLimits = {}
): AffectedTestsPlan {
  const maxNodeTests = limits.maxNodeTests ?? DEFAULT_MAX_NODE_TESTS
  const maxJestSuites = limits.maxJestSuites ?? DEFAULT_MAX_JEST_SUITES
  const normalizedChanged = [...new Set(changedFiles.map(normalizeRepoPath))]
  const broadChange = isBroadConfigChange(normalizedChanged)

  const allFiles = collectCodeFiles(rootDir, ['src', 'tests', 'scripts'])
  const knownFiles = new Set(allFiles)
  const reverseDeps = new Map<string, Set<string>>()

  for (const file of allFiles) {
    let source: string
    try {
      source = readFileSync(resolve(rootDir, file), 'utf8')
    } catch {
      continue
    }
    for (const specifier of extractRelativeSpecifiers(source)) {
      const target = resolveImportTarget(rootDir, file, specifier, knownFiles)
      if (!target) continue
      let dependents = reverseDeps.get(target)
      if (!dependents) {
        dependents = new Set<string>()
        reverseDeps.set(target, dependents)
      }
      dependents.add(file)
    }
  }

  const visitedDepth = new Map<string, number>()
  const queue: Array<{ file: string; depth: number }> = []
  for (const file of normalizedChanged) {
    if (!knownFiles.has(file)) continue
    visitedDepth.set(file, 0)
    queue.push({ file, depth: 0 })
  }

  while (queue.length > 0) {
    const current = queue.shift()!
    const dependents = reverseDeps.get(current.file)
    if (!dependents) continue
    for (const dependent of dependents) {
      if (visitedDepth.has(dependent)) continue
      visitedDepth.set(dependent, current.depth + 1)
      queue.push({ file: dependent, depth: current.depth + 1 })
    }
  }

  const affectedNode: Array<{ file: string; depth: number }> = []
  const affectedJest: Array<{ file: string; depth: number }> = []
  for (const [file, depth] of visitedDepth.entries()) {
    if (isNodeTestFile(file)) affectedNode.push({ file, depth })
    else if (isJestSuiteFile(file)) affectedJest.push({ file, depth })
  }

  const compare = (
    a: { file: string; depth: number },
    b: { file: string; depth: number }
  ): number => a.depth - b.depth || a.file.localeCompare(b.file)
  affectedNode.sort(compare)
  affectedJest.sort(compare)

  // If a repo-wide config file changed and didn't map to specific tests via imports, run a fast tooling/shared smoke subset.
  if (broadChange && affectedNode.length === 0 && affectedJest.length === 0) {
    const smokeNode = allFiles
      .filter(
        (file) =>
          isNodeTestFile(file) &&
          (file.startsWith('tests/tooling/') || file.startsWith('tests/shared/'))
      )
      .slice(0, maxNodeTests)
    return {
      nodeTests: smokeNode,
      jestSuites: [],
      totalAffectedNodeTests: smokeNode.length,
      totalAffectedJestSuites: 0,
      truncatedNodeCount: 0,
      truncatedJestCount: 0,
      broadChange: true
    }
  }

  const nodeTests = affectedNode.slice(0, maxNodeTests).map((item) => item.file)
  const jestSuites = affectedJest.slice(0, maxJestSuites).map((item) => item.file)

  return {
    nodeTests,
    jestSuites,
    totalAffectedNodeTests: affectedNode.length,
    totalAffectedJestSuites: affectedJest.length,
    truncatedNodeCount: Math.max(0, affectedNode.length - nodeTests.length),
    truncatedJestCount: Math.max(0, affectedJest.length - jestSuites.length),
    broadChange
  }
}
