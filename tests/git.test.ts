import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { branchDescendsFrom, git } from '../src/main/repository/git.ts'

test('a branch descends from a base only if it contains the base', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-git-'))
  const commit = (message: string): Promise<string> =>
    git(cwd, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--allow-empty',
      '-m',
      message
    ])
  try {
    await git(cwd, ['init', '-b', 'main'])
    await commit('Shared history')
    await git(cwd, ['branch', 'behind'])
    await commit('Only on main')
    await git(cwd, ['branch', 'ahead'])
    assert.equal(await branchDescendsFrom(cwd, 'main', 'ahead'), true)
    assert.equal(await branchDescendsFrom(cwd, 'main', 'behind'), false)
    assert.equal(await branchDescendsFrom(cwd, 'main', 'missing'), false)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
