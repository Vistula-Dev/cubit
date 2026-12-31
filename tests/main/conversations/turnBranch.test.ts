import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { SendRefusedError } from '../../../src/main/conversations/SendRefusedError.ts'
import {
  describeBranches,
  enterBranch,
  readBranch,
  startOnBranch
} from '../../../src/main/conversations/turnBranch.ts'
import type { SavedState } from '../../../src/main/persistence/SavedState.ts'
import { currentBranch } from '../../../src/main/repository/git.ts'
import type { SendRefusal } from '../../../src/shared/conversations.ts'
import type { WorkItemData } from '../../../src/shared/projects.ts'
import { gitCommands } from '../../support/gitCommands.ts'
import { temporaryRepository, type TemporaryRepository } from '../../support/temporaryRepository.ts'

// Without a Work Item nothing is saved.
const store = {} as SavedState

interface BranchRepository extends TemporaryRepository {
  /** Contains main and changes `notes.txt`. */
  tray: 'spike/tray'
}

async function repositoryWithBranches(t: TestContext): Promise<BranchRepository> {
  const repository = await temporaryRepository(t)
  await repository.write('notes.txt', 'main')
  await repository.commit('first')
  await repository.git('branch', 'old')
  await repository.commit('second')
  await repository.git('switch', '-c', 'spike/tray')
  await repository.write('notes.txt', 'tray')
  await repository.commit('tray')
  await repository.git('switch', 'main')
  return { ...repository, tray: 'spike/tray' }
}

const noChecks = async (): Promise<void> => {}

async function refusal(entering: Promise<unknown>): Promise<SendRefusal> {
  const error = await entering.then(
    () => assert.fail('The branch must be refused.'),
    (error: unknown) => error
  )
  assert.ok(error instanceof SendRefusedError, String(error))
  return error.refusal
}

test('a read-only Turn reads another branch in a temporary worktree', async (t) => {
  const { cwd, tray } = await repositoryWithBranches(t)
  const temporary = await readBranch(cwd, tray)
  assert.equal(await readFile(join(temporary.cwd, 'notes.txt'), 'utf8'), 'tray')
  assert.equal(await currentBranch(cwd), 'main')
  await temporary.discard()
  await assert.rejects(readFile(join(temporary.cwd, 'notes.txt')), { code: 'ENOENT' })
  assert.equal((await readBranch(cwd, 'main')).cwd, cwd)
})

test('a checkout that moved since the message was written asks which branch to use', async (t) => {
  const { cwd, tray, git } = await repositoryWithBranches(t)
  await git('switch', tray)
  const request = { cwd, seenBranch: 'main', branch: 'main', confirmed: false, item: undefined }

  assert.deepEqual(await refusal(enterBranch(store, request, noChecks)), {
    kind: 'confirmBranch',
    moved: true,
    currentBranch: tray,
    branch: 'main',
    canContinue: true
  })
  assert.equal(await currentBranch(cwd), tray)

  // "Continue" names the new branch, and "Switch" names what is checked out now.
  await enterBranch(store, { ...request, seenBranch: tray, branch: tray }, noChecks)
  assert.equal(await currentBranch(cwd), tray)
  await enterBranch(store, { ...request, seenBranch: tray, confirmed: true }, noChecks)
  assert.equal(await currentBranch(cwd), 'main')
})

test('a Work Item offers to stay only on a branch that contains its base', async (t) => {
  const { cwd, tray, git } = await repositoryWithBranches(t)
  const baseCommit = (await git('rev-parse', 'main')).trim()
  const item = { name: 'Item', workspace: { branch: 'main', baseCommit } } as WorkItemData
  const request = { cwd, seenBranch: 'main', branch: 'main', confirmed: false, item }
  const canContinue = async (options = {}): Promise<boolean> => {
    const refused = await refusal(enterBranch(store, { ...request, ...options }, noChecks))
    assert.ok(refused.kind === 'confirmBranch' && refused.moved)
    return refused.canContinue
  }
  await git('switch', tray)
  assert.equal(await canContinue(), true)
  assert.equal(await canContinue({ workItemBranchOnly: true }), false)
  await git('switch', 'old')
  assert.equal(await canContinue(), false)
  await enterBranch(store, { ...request, seenBranch: 'old' }, noChecks)
  assert.equal(await currentBranch(cwd), 'main')
})

test('a start that fails keeps the branch once another Turn uses the checkout', async (t) => {
  const { cwd, tray } = await repositoryWithBranches(t)
  const request = { cwd, seenBranch: 'main', branch: tray, confirmed: false, item: undefined }
  let used = false
  const assertCanSwitch = (): void => {
    if (used)
      throw new SendRefusedError({
        kind: 'checkoutBusy',
        conversation: { id: '1', title: 'Other' }
      })
  }
  const fail = async (): Promise<void> => {
    assert.equal(await currentBranch(cwd), tray)
    throw new Error('No provider.')
  }
  const start = (): Promise<void> =>
    startOnBranch(store, request, { assertCanSwitch }, noChecks, fail)
  await assert.rejects(start(), /No provider/)
  assert.equal(await currentBranch(cwd), 'main')
  await assert.rejects(
    startOnBranch(store, request, { assertCanSwitch }, noChecks, () => {
      used = true
      return fail()
    }),
    /No provider/
  )
  assert.equal(await currentBranch(cwd), tray)
})

test('a checkout that moves during the last checks also asks', async (t) => {
  const { cwd, tray, git } = await repositoryWithBranches(t)
  const request = { cwd, seenBranch: 'main', branch: 'main', confirmed: false, item: undefined }
  const move = async (): Promise<void> => void (await git('switch', tray))
  assert.deepEqual(await refusal(enterBranch(store, request, move)), {
    kind: 'confirmBranch',
    moved: true,
    currentBranch: tray,
    branch: 'main',
    canContinue: true
  })
})

test('a branch without the current work needs a confirmation', async (t) => {
  const { cwd } = await repositoryWithBranches(t)
  const request = { cwd, seenBranch: 'main', branch: 'old', confirmed: false, item: undefined }
  assert.deepEqual(await refusal(enterBranch(store, request, noChecks)), {
    kind: 'confirmBranch',
    moved: false,
    currentBranch: 'main',
    branch: 'old',
    canContinue: false
  })
  assert.equal(await currentBranch(cwd), 'main')
  await enterBranch(store, { ...request, confirmed: true }, noChecks)
  assert.equal(await currentBranch(cwd), 'old')
})

test('a failed check leaves the checkout, and a later failure can return to its branch', async (t) => {
  const { cwd, tray, git } = await repositoryWithBranches(t)
  const request = { cwd, seenBranch: 'main', branch: tray, confirmed: false, item: undefined }
  const fail = async (switching: boolean): Promise<void> => {
    assert.equal(switching, true)
    assert.equal(await currentBranch(cwd), 'main')
    throw new Error('Skill review is missing.')
  }
  await assert.rejects(enterBranch(store, request, fail), /Skill review is missing/)
  assert.equal(await currentBranch(cwd), 'main')

  const entered = await enterBranch(store, request, noChecks)
  assert.equal(await currentBranch(cwd), tray)
  await entered.leave()
  assert.equal(await currentBranch(cwd), 'main')

  await git('switch', '--detach')
  const head = await git('rev-parse', 'HEAD')
  const detached = await enterBranch(
    store,
    { ...request, seenBranch: '', confirmed: true },
    noChecks
  )
  await detached.leave()
  assert.equal(await currentBranch(cwd), '')
  assert.equal(await git('rev-parse', 'HEAD'), head)
})

test('a switch that would lose local changes names the files and keeps them', async (t) => {
  const { cwd, tray, git, write, commit } = await repositoryWithBranches(t)
  await git('switch', tray)
  await write('new file ż.txt', 'tray')
  await write('.env', 'tray')
  await commit('more')
  await git('switch', 'main')
  await write('.gitignore', '.env')
  await commit('ignore')
  const request = { cwd, seenBranch: 'main', branch: tray, confirmed: true, item: undefined }

  await write('notes.txt', 'mine')
  await write('new file ż.txt', 'mine')
  assert.deepEqual(await refusal(enterBranch(store, request, noChecks)), {
    kind: 'localChanges',
    branch: tray,
    files: ['notes.txt', 'new file ż.txt']
  })
  assert.equal(await currentBranch(cwd), 'main')
  assert.equal(await readFile(join(cwd, 'notes.txt'), 'utf8'), 'mine')

  await git('restore', 'notes.txt')
  await rm(join(cwd, 'new file ż.txt'))
  await write('.env', 'secret')
  assert.deepEqual(await refusal(enterBranch(store, request, noChecks)), {
    kind: 'localChanges',
    branch: tray,
    files: ['.env']
  })
  assert.equal(await readFile(join(cwd, '.env'), 'utf8'), 'secret')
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
