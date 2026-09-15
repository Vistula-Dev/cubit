import { execFile } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { basename, extname, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const contentBudget = 24_000
const fileBudget = 6_000
const textExtensions = new Set([
  '.c',
  '.cpp',
  '.cs',
  '.css',
  '.go',
  '.html',
  '.java',
  '.js',
  '.json',
  '.jsx',
  '.kt',
  '.md',
  '.php',
  '.py',
  '.rb',
  '.rs',
  '.swift',
  '.toml',
  '.ts',
  '.tsx',
  '.vue',
  '.xml',
  '.yaml',
  '.yml'
])
const manifests = new Set([
  'cargo.toml',
  'composer.json',
  'gemfile',
  'go.mod',
  'mix.exs',
  'package.json',
  'pom.xml',
  'pubspec.yaml',
  'pyproject.toml',
  'requirements.txt'
])

function priority(path: string): number {
  const name = basename(path).toLowerCase()
  if (name.startsWith('readme')) return 0
  if (manifests.has(name) || name.endsWith('.csproj')) return 1
  if (/^(src\/)?(app|index|main)\.[^.]+$/i.test(path)) return 2
  if (path.startsWith('src/')) return 3
  return 4
}

export async function repositoryEvidence(directory: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', directory, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 5000
  }).catch(() => {
    throw new Error('Could not read the repository file list.')
  })
  const files = stdout.split('\0').filter(Boolean).sort()
  if (!files.length) throw new Error('The repository has no tracked files to summarize.')

  const root = `${resolve(directory)}${sep}`
  const sections = [`Tracked files:\n${files.slice(0, 400).join('\n')}`]
  let remaining = contentBudget
  const candidates = files
    .filter(
      (path) =>
        textExtensions.has(extname(path).toLowerCase()) ||
        manifests.has(basename(path).toLowerCase())
    )
    .sort((left, right) => priority(left) - priority(right) || left.localeCompare(right))

  for (const path of candidates) {
    if (remaining <= 0) break
    const absolute = resolve(directory, path)
    if (!absolute.startsWith(root)) continue
    const details = await lstat(absolute).catch(() => null)
    const size = details?.isFile() ? details.size : 0
    if (!size || size > 200_000) continue
    const content = await readFile(absolute, 'utf8')
    if (content.includes('\0')) continue
    const excerpt = content.slice(0, Math.min(fileBudget, remaining)).trim()
    if (!excerpt) continue
    sections.push(`File: ${path}\n${excerpt}`)
    remaining -= excerpt.length
  }

  return sections.join('\n\n')
}
