import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  branchesContaining,
  descendsFrom,
  git,
  gitHubRemotes
} from '../../../src/main/repository/git.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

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
    assert.equal(await descendsFrom(cwd, 'main', 'ahead'), true)
    assert.equal(await descendsFrom(cwd, 'main', 'behind'), false)
    assert.equal(await descendsFrom(cwd, 'main', 'missing'), false)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('one command finds the branches that contain a base, and none contain a missing one', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  assert.deepEqual(await branchesContaining(cwd, 'main'), [], 'main has no commit yet')
  await repository.commit('Shared history')
  await repository.git('branch', 'behind')
  const base = await repository.commit('Only on main')
  await repository.git('branch', 'ahead')
  const commands = await gitCommands(async () => {
    assert.deepEqual(await branchesContaining(cwd, base), ['ahead', 'main'])
  })
  assert.equal(commands.length, 1)
  assert.deepEqual(await branchesContaining(cwd, 'behind'), ['ahead', 'behind', 'main'])
  for (const missing of ['missing', '', '0'.repeat(40)])
    assert.deepEqual(await branchesContaining(cwd, missing), [], missing)
})

test('one command reads the GitHub remotes and leaves out ambiguous push destinations', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  const remote = (...args: string[]): Promise<string> => repository.git('remote', ...args)
  assert.deepEqual(await gitHubRemotes(cwd), [])
  await remote('add', 'origin', 'https://github.com/owner/repo.git')
  await remote('add', 'fork', 'git@github.com:owner/upstream.git')
  await remote('set-url', '--push', 'fork', 'git@github.com:me/fork.git')
  await repository.git('config', 'remote.fork.partialclonefilter', 'blob:none')
  await remote('add', 'two', 'https://github.com/owner/one.git')
  await remote('set-url', '--add', '--push', 'two', 'https://github.com/owner/one.git')
  await remote('set-url', '--add', '--push', 'two', 'https://github.com/owner/other.git')
  await remote('add', 'elsewhere', 'https://example.com/owner/repo.git')
  const origin = { name: 'origin', owner: 'owner', repository: 'repo' }
  const commands = await gitCommands(async () => {
    assert.deepEqual(await gitHubRemotes(cwd), [
      { name: 'fork', owner: 'me', repository: 'fork' },
      origin
    ])
  })
  assert.deepEqual(commands, ['remote -v'])
  assert.deepEqual(await gitHubRemotes(cwd, false), [
    { name: 'fork', owner: 'owner', repository: 'upstream' },
    origin,
    { name: 'two', owner: 'owner', repository: 'one' }
  ])
})
