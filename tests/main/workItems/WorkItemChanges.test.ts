import assert from 'node:assert/strict'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { WorkItemChanges } from '../../../src/main/workItems/WorkItemChanges.ts'
import type { ChangedFile } from '../../../src/shared/workItems/changeSet.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

const summary = (files: ChangedFile[]): string[] =>
  files.map(({ group, kind, path, previousPath }) =>
    [group, kind, ...(previousPath ? [previousPath] : []), path].join(' ')
  )

test('edited, staged and untracked files are new changes, and ignored files are not listed', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.write('edited.txt', 'base\n')
  await repository.write('staged.txt', 'base\n')
  await repository.write('.gitignore', 'ignored.txt\n')
  const base = await repository.commit('base')
  const read = (): ReturnType<WorkItemChanges['read']> =>
    changes.read({ cwd: repository.cwd, baseCommit: base, acceptedCommit: base })
  const changes = new WorkItemChanges()
  assert.deepEqual((await read()).changeSet.files, [])

  await repository.write('edited.txt', 'edited\n')
  await repository.write('staged.txt', 'staged\n')
  await repository.git('add', 'staged.txt')
  await mkdir(join(repository.cwd, 'new folder'))
  await repository.write('new folder/zażółć.txt', 'new\n')
  await repository.write('ignored.txt', 'ignored')
  const { branch, changeSet, tooLarge } = await read()
  assert.equal(branch, 'main')
  assert.equal(tooLarge, false)
  assert.deepEqual(summary(changeSet.files), [
    'new modified edited.txt',
    'new added new folder/zażółć.txt',
    'new modified staged.txt'
  ])
  assert.deepEqual(
    changeSet.files.map(({ uncommitted, untracked, sizeBytes }) => [
      uncommitted,
      untracked,
      sizeBytes
    ]),
    [
      [true, false, 7],
      [true, true, 4],
      [true, false, 7]
    ]
  )
})

test('a file changed before and after the last acceptance is in both groups', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  const content = 'a line that identifies the file\n'.repeat(10)
  await repository.write('old.txt', content)
  await repository.write('removed.txt', 'base\n')
  const base = await repository.commit('base')
  await repository.write('both.txt', 'accepted\n')
  await repository.write('accepted.txt', 'accepted\n')
  const accepted = await repository.commit('accepted')
  await repository.write('both.txt', 'saved\n')
  await repository.commit('saved')
  await rename(join(cwd, 'old.txt'), join(cwd, 'renamed.txt'))
  await rm(join(cwd, 'removed.txt'))
  const { changeSet } = await new WorkItemChanges().read({
    cwd,
    baseCommit: base,
    acceptedCommit: accepted
  })
  assert.deepEqual(summary(changeSet.files), [
    'new modified both.txt',
    'new deleted removed.txt',
    'new renamed old.txt renamed.txt',
    'accepted added accepted.txt',
    'accepted added both.txt'
  ])
  assert.deepEqual(
    changeSet.files.map(({ uncommitted }) => uncommitted),
    [false, true, true, false, false]
  )
})

test('an uncommitted edit that undoes a saved version is still a new change', async (t) => {
  const repository = await temporaryRepository(t)
  const base = await repository.commit('base')
  await repository.write('saved.txt', 'saved\n')
  await repository.commit('saved')
  await rm(join(repository.cwd, 'saved.txt'))
  const { changeSet } = await new WorkItemChanges().read({
    cwd: repository.cwd,
    baseCommit: base,
    acceptedCommit: base
  })
  assert.deepEqual(summary(changeSet.files), ['new deleted saved.txt'])
})

test('a staged edit that is undone on disk is unsaved, although acceptance would not cover it', async (t) => {
  const repository = await temporaryRepository(t)
  await repository.write('file.txt', 'base\n')
  const base = await repository.commit('base')
  await repository.write('file.txt', 'staged\n')
  await repository.git('add', '.')
  await repository.write('file.txt', 'base\n')
  const { changeSet, unsavedFiles } = await new WorkItemChanges().read({
    cwd: repository.cwd,
    baseCommit: base,
    acceptedCommit: base
  })
  assert.deepEqual(changeSet.files, [])
  assert.equal(unsavedFiles, 1)
})

test('the ID changes with content, names and commits, but not when a file is staged', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  const base = await repository.commit('base')
  const changes = new WorkItemChanges()
  const id = async (): Promise<string> =>
    (await changes.read({ cwd, baseCommit: base, acceptedCommit: base })).changeSet.id
  await repository.write('file.txt', 'one\n')
  const seen = [await id()]
  const step = async (change: () => Promise<unknown>): Promise<void> => {
    await change()
    const next = await id()
    assert.ok(!seen.includes(next))
    seen.push(next)
  }
  // The same size, so only the time tells the edit apart.
  await step(() => repository.write('file.txt', 'two\n'))
  await step(() => rename(join(cwd, 'file.txt'), join(cwd, 'other.txt')))
  await repository.git('add', '.')
  assert.equal(await id(), seen.at(-1))
  await step(() => repository.commit('saved'))
  await step(() => rm(join(cwd, 'other.txt')))
})

test('an unchanged worktree costs one status command, and a locked index does not matter', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  await repository.write('file.txt', 'base\n')
  const base = await repository.commit('base')
  await repository.write('file.txt', 'changed\n')
  await writeFile(join(cwd, '.git', 'index.lock'), '')
  const changes = new WorkItemChanges()
  const subject = { cwd, baseCommit: base, acceptedCommit: base }
  const first = await changes.read(subject)
  assert.equal(first.changeSet.files.length, 1)
  const commands = await gitCommands(async () =>
    assert.deepEqual(await changes.read(subject), first)
  )
  assert.equal(commands.length, 1)
  assert.match(commands[0], /^--no-optional-locks status /)
})

test('a very large staged file is reported, and a new one is only listed without content', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  const base = await repository.commit('base')
  await repository.write('large.txt', 'large line of text\n'.repeat(600_000))
  const changes = new WorkItemChanges()
  const subject = { cwd, baseCommit: base, acceptedCommit: base }
  const untracked = await changes.read(subject)
  assert.equal(untracked.tooLarge, false)
  assert.equal(untracked.changeSet.files[0].contentShown, false)
  await repository.git('add', '.')
  assert.equal((await changes.read(subject)).tooLarge, true)
})
