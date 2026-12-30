import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  hasUncommittedChanges,
  repositoryChanges
} from '../../../src/main/repository/workspaceChanges.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

test('uncommitted changes are found with one status command and no diffs', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  await repository.write('tracked.txt', 'base\n')
  await repository.write('.gitignore', 'ignored.txt\n')
  await repository.commit('base')
  await repository.write('ignored.txt', 'ignored')
  assert.equal(await hasUncommittedChanges(cwd), false)

  await repository.write('tracked.txt', 'changed\n')
  assert.equal(await hasUncommittedChanges(cwd), true)
  await repository.git('add', '.')
  assert.equal(await hasUncommittedChanges(cwd), true)
  await repository.commit('changed')
  // The user's own configuration must not hide new files.
  await repository.git('config', 'status.showUntrackedFiles', 'no')
  for (let index = 0; index < 5; index++) await repository.write(`new-${index}.txt`, 'new')
  const commands = await gitCommands(async () =>
    assert.equal(await hasUncommittedChanges(cwd), true)
  )
  assert.deepEqual(commands, [
    '--no-optional-locks status --porcelain=v1 --untracked-files=normal --ignore-submodules=untracked'
  ])
})

test('new files inside a submodule are not uncommitted changes', async (t) => {
  const library = await temporaryRepository(t)
  await library.write('library.txt', 'base\n')
  await library.commit('base')
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  await repository.git('-c', 'protocol.file.allow=always', 'submodule', 'add', library.cwd, 'sub')
  await repository.commit('add submodule')
  await repository.write('sub/artifact.txt', 'built')
  assert.equal(await hasUncommittedChanges(cwd), false)
  await repository.write('sub/library.txt', 'changed\n')
  assert.equal(await hasUncommittedChanges(cwd), true)
})

test('new files appear as diffs, and oversized ones are listed without their content', async (t) => {
  const repository = await temporaryRepository(t)
  const base = await repository.commit('base')
  await repository.write('small file.txt', 'small content\n')
  await repository.write('binary.bin', Buffer.from([0, 1, 2]))
  await repository.write('large.txt', 'large content\n'.repeat(100_000))
  const { changedFiles, workingTreeDiff } = await repositoryChanges(repository.cwd, base)
  assert.deepEqual(changedFiles.toSorted(), ['binary.bin', 'large.txt', 'small file.txt'])
  assert.match(workingTreeDiff, /^\+small content$/m)
  assert.match(workingTreeDiff, /^Binary files \/dev\/null and b\/binary\.bin differ$/m)
  assert.match(workingTreeDiff, /^diff --git a\/large\.txt b\/large\.txt\nnew file: large\.txt \(/m)
  assert.doesNotMatch(workingTreeDiff, /large content/)
})

test('the diffs of many new files stay within a total size and number', async (t) => {
  const repository = await temporaryRepository(t)
  const base = await repository.commit('base')
  const names = Array.from({ length: 210 }, (_, index) => `file-${index}.txt`)
  await Promise.all(names.map((name) => writeFile(join(repository.cwd, name), 'x\n')))
  await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      repository.write(`big-${index}.txt`, `${'y'.repeat(99)}\n`.repeat(9_000))
    )
  )
  let diff = ''
  const commands = await gitCommands(async () => {
    const changes = await repositoryChanges(repository.cwd, base)
    assert.equal(changes.changedFiles.length, 218)
    diff = changes.workingTreeDiff
  })
  assert.equal(commands.filter((command) => command.includes('--no-index')).length, 200)
  assert.ok(diff.length < 6_000_000, `${diff.length} characters`)
  assert.equal(diff.match(/^diff --git /gm)?.length, 218)
})
