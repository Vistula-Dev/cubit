import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

const execute = promisify(execFile)

test('pre-commit preserves partially staged files and unrelated edits and deletions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-pre-commit-'))
  const git = async (...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd: directory })).stdout.trim()
  try {
    await git('init')
    await git('config', 'user.name', 'Test')
    await git('config', 'user.email', 'test@example.com')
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
