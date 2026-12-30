import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const SCREENSHOTS_REF = 'refs/heads/pr-screenshots'
const IMAGE_EXTENSIONS = new Set(['.png', '.gif', '.jpg', '.jpeg', '.webp'])
const PUSH_ATTEMPTS = 3

function git(rootDir: string, args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  }).trim()
}

function commitImages(rootDir: string, folder: string, files: string[]): string {
  const branchExists = git(rootDir, ['ls-remote', 'origin', SCREENSHOTS_REF]) !== ''
  if (branchExists) git(rootDir, ['fetch', '--no-tags', 'origin', SCREENSHOTS_REF])
  const parent = branchExists ? git(rootDir, ['rev-parse', 'FETCH_HEAD']) : undefined

  // A separate index leaves the checkout and anything staged in it alone.
  const indexDirectory = mkdtempSync(join(tmpdir(), 'cubit-pr-screenshots-'))
  const env = { GIT_INDEX_FILE: join(indexDirectory, 'index') }
  try {
    if (parent) git(rootDir, ['read-tree', parent], env)
    for (const file of files) {
      const blob = git(rootDir, ['hash-object', '-w', '--no-filters', resolve(rootDir, file)])
      const entry = `100644,${blob},${folder}/${basename(file)}`
      git(rootDir, ['update-index', '--add', '--cacheinfo', entry], env)
    }
    const tree = git(rootDir, ['write-tree'], env)
    const message = `Add screenshots for ${folder}`
    return git(rootDir, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message])
  } finally {
    rmSync(indexDirectory, { force: true, recursive: true })
  }
}

/** Pushes images to the screenshots branch and returns Markdown that shows them in a pull request. */
export function publishScreenshots(rootDir: string, files: string[]): string {
  if (files.length === 0) throw new Error('Usage: pnpm pr:screenshots <image> [<image> ...]')
  const unsupported = files.find((file) => !IMAGE_EXTENSIONS.has(extname(file).toLowerCase()))
  if (unsupported) throw new Error(`Not an image: ${unsupported}`)
  if (new Set(files.map((file) => basename(file).toLowerCase())).size !== files.length)
    throw new Error('Two images have the same file name. Rename one of them.')

  const remote = git(rootDir, ['config', '--get', 'remote.origin.url'])
  const repository = /github\.com[:/](.+?\/.+?)(?:\.git)?\/?$/.exec(remote)?.[1]
  if (!repository) throw new Error('The origin remote is not a GitHub repository.')
  const folder = git(rootDir, ['branch', '--show-current'])
  if (!folder) throw new Error('Check out the pull request branch first.')

  for (let attempt = 1; ; attempt++) {
    const commit = commitImages(rootDir, folder, files)
    try {
      // The hook checks code, and this branch holds only images.
      git(rootDir, ['push', '--no-verify', 'origin', `${commit}:${SCREENSHOTS_REF}`])
    } catch (error) {
      // Another agent may have pushed since the fetch.
      if (attempt < PUSH_ATTEMPTS && /rejected/.test(String(error))) continue
      throw error
    }
    return files
      .map((file) => {
        const name = basename(file)
        const path = [...folder.split('/'), name].map(encodeURIComponent).join('/')
        const alt = basename(file, extname(file)).replaceAll(/[-_]/g, ' ')
        return `![${alt}](https://github.com/${repository}/blob/${commit}/${path}?raw=true)`
      })
      .join('\n')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(publishScreenshots(process.cwd(), process.argv.slice(2)))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
