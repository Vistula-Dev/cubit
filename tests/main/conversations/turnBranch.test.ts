import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { describeBranches, enterBranch } from '../../../src/main/conversations/turnBranch.ts'
import type { SavedState } from '../../../src/main/persistence/SavedState.ts'
import { currentBranch, git } from '../../../src/main/repository/git.ts'
import { WorkspaceGitError } from '../../../src/main/repository/WorkspaceGitError.ts'
import type { WorkItemData } from '../../../src/shared/projects.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'

// Without a Work Item nothing is saved.
const store = {} as SavedState

test('a read-only Turn gets a temporary worktree and a refused switch is explained', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-turn-branch-'))
  const commit = async (content: string): Promise<void> => {
    await writeFile(join(cwd, 'file.txt'), content)
    await git(cwd, ['add', '.'])
    const author = ['-c', 'user.name=Cubit', '-c', 'user.email=cubit@example.invalid']
    await git(cwd, [...author, 'commit', '-m', content])
  }
  try {
    await git(cwd, ['init', '-b', 'main'])
    await commit('first')
    await git(cwd, ['switch', '-c', 'other'])
    await commit('second')
    await git(cwd, ['switch', 'main'])
    const request = { branch: 'other', cwd, confirmed: true, item: undefined }

    const temporary = await enterBranch(store, { ...request, readOnly: true })
    assert.equal(await readFile(join(temporary.cwd, 'file.txt'), 'utf8'), 'second')
    assert.equal(await currentBranch(cwd), 'main')
    await temporary.discard()
    await assert.rejects(readFile(join(temporary.cwd, 'file.txt')), { code: 'ENOENT' })

    await writeFile(join(cwd, 'file.txt'), 'uncommitted')
    await assert.rejects(enterBranch(store, { ...request, readOnly: false }), WorkspaceGitError)
    assert.equal(await currentBranch(cwd), 'main')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

test('branch ownership takes the same number of Git commands for any number of branches', async (t) => {
  const repository = await temporaryRepository(t)
  const { cwd } = repository
  await repository.commit('first')
  await repository.git('branch', 'unrelated')
  const baseCommit = await repository.commit('second')
  await repository.git('branch', 'cubit/item')
  const item = {
    name: 'Item',
    workspace: { branch: 'cubit/item', baseCommit }
  } as WorkItemData
  const few = await gitCommands(() => describeBranches(cwd, item))
  for (let index = 0; index < 10; index++) await repository.git('branch', `extra-${index}`)
  const many = await gitCommands(async () => {
    const { branches } = await describeBranches(cwd, item)
    assert.equal(branches.length, 13)
    assert.deepEqual(
      branches.filter(({ owned }) => !owned).map(({ name }) => name),
      ['unrelated']
    )
  })
  assert.equal(many.length, few.length)

  // The recorded branch belongs to the Work Item even if its base is gone.
  const lost = { ...item, workspace: { ...item.workspace!, baseCommit: '0'.repeat(40) } }
  const { branches } = await describeBranches(cwd, lost)
  assert.deepEqual(
    branches.filter(({ owned }) => owned).map(({ name }) => name),
    ['cubit/item']
  )
})
