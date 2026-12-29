import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { isDocsOnlyChange } from '../../scripts/affected-tests.ts'
import { detectPushChanges } from '../../scripts/pre-push.ts'

const execute = promisify(execFile)
const ZERO_SHA = '0000000000000000000000000000000000000000'

async function initTempRepo(prefix: string): Promise<{
  directory: string
  git: (...args: string[]) => Promise<string>
}> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  const git = async (...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd: directory })).stdout.trim()
  await git('init', '-b', 'dev')
  await git('config', 'user.name', 'Test')
  await git('config', 'user.email', 'test@example.com')
  return { directory, git }
}

test('detectPushChanges handles docs-only, spaces, deletions, and multi-commit pushes', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-push-')
  try {
    await mkdir(join(directory, 'docs'), { recursive: true })
    await mkdir(join(directory, 'src'), { recursive: true })
    await writeFile(join(directory, 'docs', 'old doc.md'), '# Old\n')
    await writeFile(join(directory, 'src', 'index.ts'), 'export const v = 1\n')
    await git('add', '.')
    await git('commit', '-m', 'base')
    const baseSha = await git('rev-parse', 'HEAD')

    // Docs-only commit with spaced filename and deleted file.
    await writeFile(join(directory, 'docs', 'new guide.md'), '# Guide\n')
    await rm(join(directory, 'docs', 'old doc.md'))
    await git('add', '-A')
    await git('commit', '-m', 'docs update')
    const docsSha = await git('rev-parse', 'HEAD')

    const docsDetection = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: `refs/heads/dev ${docsSha} refs/heads/dev ${baseSha}\n`
    })
    assert.equal(docsDetection.status, 'ok')
    assert.deepEqual(docsDetection.files, ['docs/new guide.md', 'docs/old doc.md'])
    assert.equal(isDocsOnlyChange(docsDetection.files), true)

    // Earlier code commit followed by a docs-only commit must still include the code change.
    await git('checkout', '-b', 'feature/mixed', baseSha)
    await writeFile(join(directory, 'src', 'index.ts'), 'export const v = 2\n')
    await git('add', 'src/index.ts')
    await git('commit', '-m', 'code change')
    await writeFile(join(directory, 'docs', 'followup.md'), '# Followup\n')
    await git('add', 'docs/followup.md')
    await git('commit', '-m', 'docs followup')
    const mixedSha = await git('rev-parse', 'HEAD')

    // Push as a new branch (remoteSha = ZERO_SHA), using dev as merge-base.
    const mixedDetection = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: `refs/heads/feature/mixed ${mixedSha} refs/heads/feature/mixed ${ZERO_SHA}\n`
    })
    assert.equal(mixedDetection.status, 'ok')
    assert.deepEqual(mixedDetection.files, ['docs/followup.md', 'src/index.ts'])
    assert.equal(isDocsOnlyChange(mixedDetection.files), false)

    // Multiple refs in a single push combine changes across all refs.
    const multiRefDetection = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: [
        `refs/heads/dev ${docsSha} refs/heads/dev ${baseSha}`,
        `refs/heads/feature/mixed ${mixedSha} refs/heads/feature/mixed ${ZERO_SHA}`
      ].join('\n')
    })
    assert.equal(multiRefDetection.status, 'ok')
    assert.equal(isDocsOnlyChange(multiRefDetection.files), false)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('detectPushChanges catches renames crossing the docs boundary', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-push-rename-')
  try {
    await mkdir(join(directory, 'src'), { recursive: true })
    await mkdir(join(directory, 'docs'), { recursive: true })
    await writeFile(join(directory, 'src', 'module.ts'), 'export const x = 1\n')
    await git('add', '.')
    await git('commit', '-m', 'base')
    const baseSha = await git('rev-parse', 'HEAD')

    await git('mv', 'src/module.ts', 'docs/module.md')
    await git('commit', '-m', 'rename across docs boundary')
    const renameSha = await git('rev-parse', 'HEAD')

    const detection = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: `refs/heads/dev ${renameSha} refs/heads/dev ${baseSha}\n`
    })
    assert.equal(detection.status, 'ok')
    assert.deepEqual(detection.files, ['docs/module.md', 'src/module.ts'])
    assert.equal(isDocsOnlyChange(detection.files), false)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('detectPushChanges handles delete-only pushes and falls back on unsafe inputs', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-push-fallback-')
  try {
    await writeFile(join(directory, 'README.md'), '# Repo\n')
    await git('add', '.')
    await git('commit', '-m', 'base')
    const baseSha = await git('rev-parse', 'HEAD')

    const deleteOnly = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: `(delete) ${ZERO_SHA} refs/heads/old ${baseSha}\n`
    })
    assert.equal(deleteOnly.status, 'delete-only')

    const emptyStdin = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: ''
    })
    assert.equal(emptyStdin.status, 'fallback')

    const malformedStdin = detectPushChanges(directory, {
      fromGitHook: true,
      stdin: 'refs/heads/dev only-two-fields\n'
    })
    assert.equal(malformedStdin.status, 'fallback')
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
