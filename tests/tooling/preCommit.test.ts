import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { planPreCommit } from '../../scripts/pre-commit.ts'

const execute = promisify(execFile)

async function initTempRepo(prefix: string): Promise<{
  directory: string
  git: (...args: string[]) => Promise<string>
}> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  const git = async (...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd: directory })).stdout.trim()
  await git('init')
  await git('config', 'user.name', 'Test')
  await git('config', 'user.email', 'test@example.com')
  return { directory, git }
}

test('pre-commit preserves partially staged files and unrelated edits and deletions', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-commit-')
  try {
    await git('config', 'core.hooksPath', '.hooks')
    for (const name of ['partial.txt', 'unrelated.txt', 'deleted.txt'])
      await writeFile(join(directory, name), 'original\n')
    await git('add', '.')
    await git('commit', '-m', 'base')
    await writeFile(join(directory, 'partial.txt'), 'staged\n')
    await git('add', 'partial.txt')
    await writeFile(join(directory, 'partial.txt'), 'staged\nunstaged\n')
    await writeFile(join(directory, 'unrelated.txt'), 'unfinished\n')
    await rm(join(directory, 'deleted.txt'))
    await writeFile(join(directory, 'untracked.txt'), 'untracked\n')
    const hooks = join(directory, '.hooks')
    const bin = join(directory, 'bin')
    await mkdir(hooks)
    await mkdir(bin)
    const hook = join(hooks, 'pre-commit')
    await writeFile(hook, `#!/bin/sh\nset -e\n${await readFile('.husky/pre-commit', 'utf8')}`)
    const pnpm = join(bin, 'pnpm')
    // Validation is stubbed so this test isolates the real hook's staging behavior.
    await writeFile(pnpm, '#!/bin/sh\nexit 0\n')
    await chmod(hook, 0o755)
    await chmod(pnpm, 0o755)
    await execute('git', ['commit', '-m', 'partial change'], {
      cwd: directory,
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }
    })
    assert.equal(await git('show', 'HEAD:partial.txt'), 'staged')
    assert.equal(await git('show', 'HEAD:unrelated.txt'), 'original')
    assert.equal(await git('show', 'HEAD:deleted.txt'), 'original')
    assert.equal(await readFile(join(directory, 'partial.txt'), 'utf8'), 'staged\nunstaged\n')
    assert.equal(await git('diff', '--cached'), '')
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('planPreCommit scopes docs-only staged changes including spaces and deletions', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-commit-docs-')
  try {
    await mkdir(join(directory, 'docs'), { recursive: true })
    await writeFile(join(directory, 'docs', 'obsolete guide.md'), '# Old\n')
    await git('add', '.')
    await git('commit', '-m', 'base')

    await writeFile(join(directory, 'docs', 'new guide.md'), '# New\n')
    await rm(join(directory, 'docs', 'obsolete guide.md'))
    await git('add', '-A')

    const plan = planPreCommit(directory)
    assert.equal(plan.kind, 'docs-only')
    assert.deepEqual(plan.files, ['docs/new guide.md', 'docs/obsolete guide.md'])
    assert.deepEqual(plan.existingFiles, ['docs/new guide.md'])
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('planPreCommit triggers full check for mixed changes and renames crossing docs boundary', async () => {
  const { directory, git } = await initTempRepo('cubit-pre-commit-mixed-')
  try {
    await mkdir(join(directory, 'src'), { recursive: true })
    await mkdir(join(directory, 'docs'), { recursive: true })
    await writeFile(join(directory, 'src', 'feature.ts'), 'export const answer = 42\n')
    await git('add', '.')
    await git('commit', '-m', 'base')

    // Rename a code file into docs/ — must not be treated as docs-only.
    await git('mv', 'src/feature.ts', 'docs/feature.md')
    const renamePlan = planPreCommit(directory)
    assert.equal(renamePlan.kind, 'full')

    // Reset and stage a mixed docs + code change.
    await git('reset', '--hard', 'HEAD')
    await mkdir(join(directory, 'docs'), { recursive: true })
    await writeFile(join(directory, 'docs', 'notes.md'), '# Notes\n')
    await writeFile(join(directory, 'src', 'feature.ts'), 'export const answer = 43\n')
    await git('add', '.')
    const mixedPlan = planPreCommit(directory)
    assert.equal(mixedPlan.kind, 'full')
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('planPreCommit falls back to full check when staged files cannot be determined', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-pre-commit-nogit-'))
  try {
    const plan = planPreCommit(directory)
    assert.equal(plan.kind, 'full')
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
