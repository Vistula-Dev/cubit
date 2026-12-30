import { appendFile, chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { RuntimeConversation } from '../../../src/main/conversations/RuntimeConversation.ts'
import { getSavedVersions, type SavedVersion } from '../../../src/shared/workItems/savedVersions.ts'
import { ImplementationFixture } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture
let id: string
let workspace: string

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
  id = await fixture.implement()
  workspace = await fixture.workspace()
})
afterEach(async () => {
  jest.restoreAllMocks()
  await fixture.close()
})
jest.setTimeout(45_000)

const read = (file: string): Promise<string> => readFile(join(workspace, file), 'utf8')
const exists = (file: string): Promise<boolean> =>
  read(file).then(
    () => true,
    () => false
  )
const git = (...args: string[]): Promise<string> => fixture.git(args, workspace)
const versions = async (): Promise<SavedVersion[]> =>
  getSavedVersions((await fixture.workItem()).timeline)
const blocked = async (): Promise<string | null> =>
  (await fixture.run({ action: 'goBackStatus', conversationId: id })).blocked

/** Saves another version by letting the agent write one file. */
async function writeWithAgent(file: string, content: string): Promise<void> {
  const turns = fixture.latest(id).turns.length
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: `write file ${file}: ${content}`,
    permission: 'allowSafe'
  })
  await fixture.finished(id, turns + 1)
}

test('goes back with own edits saved, keeps ignored files, and returns to the later version', async () => {
  await writeWithAgent('startup.ts', 'version two')
  const [turn1, turn2] = fixture.latest(id).turns
  const remote = join(workspace, '..', 'remote.git')
  await fixture.git(['init', '--bare', remote], workspace)
  await git('push', remote, 'HEAD:refs/heads/work')
  const pushed = await git('rev-parse', 'HEAD')
  await appendFile(
    resolve(workspace, await git('rev-parse', '--git-path', 'info/exclude')),
    '\n*.log\n'
  )
  await writeFile(join(workspace, 'local.log'), 'ignored')
  await writeFile(join(workspace, 'startup.ts'), 'edited by hand')

  const { preview } = await fixture.run({
    action: 'previewGoBack',
    conversationId: id,
    target: { version: 1 }
  })
  expect(preview).toMatchObject({
    version: { number: 1 },
    files: ['startup.ts'],
    unsavedFiles: ['startup.ts'],
    movedTurnIds: [turn2.id],
    undoesDelivery: false
  })
  expect(await versions()).toHaveLength(2)

  expect(
    await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  ).toEqual({ ok: true })
  expect(await exists('startup.ts')).toBe(false)
  expect(await read('local.log')).toBe('ignored')
  expect(await git('status', '--porcelain')).toBe('')
  const wentBack = await versions()
  expect(wentBack.map(({ number }) => number)).toEqual([1, 2, 3, 4])
  expect(wentBack[2]).toMatchObject({ files: ['startup.ts'], turnId: turn2.id, trigger: 'user' })
  expect(wentBack[3]).toMatchObject({ restores: 1, turnId: turn1.id })
  expect(await git('rev-parse', 'HEAD^{tree}')).toBe(
    await git('rev-parse', `${wentBack[0].commit}^{tree}`)
  )
  const [attempt] = fixture.latest(id).earlierAttempts
  expect(fixture.latest(id).turns.map(({ id }) => id)).toEqual([turn1.id])
  expect(attempt).toMatchObject({ version: 3, turns: [{ id: turn2.id }] })

  // The branch only gained commits, so it can be pushed again without force.
  await git('merge-base', '--is-ancestor', pushed, 'HEAD')
  await git('push', remote, 'HEAD:refs/heads/work')

  await fixture.run({ action: 'goBack', conversationId: id, target: { attemptId: attempt.id } })
  expect(await read('startup.ts')).toBe('edited by hand')
  expect(fixture.latest(id).turns.map(({ id }) => id)).toEqual([turn1.id, turn2.id])
  expect(fixture.latest(id).earlierAttempts).toEqual([])
  expect((await versions()).at(-1)).toMatchObject({ number: 5, restores: 3, turnId: turn2.id })

  // The Conversation continues normally from here.
  await writeWithAgent('next.txt', 'next')
  expect((await versions()).at(-1)).toMatchObject({ number: 6, files: ['next.txt'] })
})

test('a failing hook while saving own edits leaves files and messages unchanged', async () => {
  await writeWithAgent('startup.ts', 'version two')
  const hooks = join(workspace, '..', 'hooks')
  await mkdir(hooks, { recursive: true })
  await writeFile(join(hooks, 'pre-commit'), '#!/bin/sh\necho "lint failed" >&2\nexit 1\n')
  await chmod(join(hooks, 'pre-commit'), 0o755)
  await git('config', 'core.hooksPath', hooks)
  await writeFile(join(workspace, 'startup.ts'), 'edited by hand')
  const head = await git('rev-parse', 'HEAD')

  expect(
    await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  ).toMatchObject({
    notRestored: expect.stringContaining('nothing changed'),
    output: expect.stringContaining('lint failed')
  })
  expect(await git('rev-parse', 'HEAD')).toBe(head)
  expect(await read('startup.ts')).toBe('edited by hand')
  expect(fixture.latest(id).turns).toHaveLength(2)
  expect(await versions()).toHaveLength(2)

  // The secrets check stops it in the same way.
  await git('config', '--unset', 'core.hooksPath')
  fixture.beforeSave = () => 'Refused secret file.'
  expect(
    await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  ).toMatchObject({ notRestored: expect.stringContaining('Refused secret file.') })
  expect(await git('rev-parse', 'HEAD')).toBe(head)
  expect(fixture.latest(id).turns).toHaveLength(2)
})

test('is refused with a reason while the agent works, during a save, a merge and on another branch', async () => {
  await writeWithAgent('second.txt', 'two')
  expect(await blocked()).toBeNull()
  const refusal = (): Promise<string> =>
    fixture.refusal({ action: 'goBack', conversationId: id, target: { version: 1 } })

  const gitDir = resolve(workspace, await git('rev-parse', '--git-dir'))
  await writeFile(join(gitDir, 'MERGE_HEAD'), await git('rev-parse', 'HEAD'))
  expect(await blocked()).toContain('merge or rebase')
  expect(await refusal()).toContain('merge or rebase')
  await rm(join(gitDir, 'MERGE_HEAD'))

  await git('checkout', '-b', 'other-branch')
  expect(await blocked()).toContain('Work Item branch')
  expect(await refusal()).toContain('Work Item branch')
  await git('checkout', 'cubit/yellow-interface')

  await writeFile(join(workspace, 'own.txt'), 'own')
  let release!: () => void
  const gate = new Promise<null>((resolveGate) => {
    release = () => resolveGate(null)
  })
  fixture.beforeSave = () => gate
  const saving = fixture.run({ action: 'saveVersion', conversationId: id })
  await waitFor(async () => (await blocked()) === 'Wait until the version is saved.')
  expect(await refusal()).toContain('version is saved')
  release()
  await saving

  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'wait to stop',
    permission: 'allowSafe'
  })
  await waitFor(() => exists('partial.txt'))
  expect(await blocked()).toBe('Wait for the agent to finish.')
  expect(await refusal()).toBe('Wait for the agent to finish.')
  expect(await versions()).toHaveLength(3)
  await fixture.run({ action: 'stop', conversationId: id })
  await fixture.finished(id, 3)
})

test('moves only the messages again after that part failed', async () => {
  await writeWithAgent('second.txt', 'two')
  const [turn1, turn2] = fixture.latest(id).turns
  jest
    .spyOn(RuntimeConversation.prototype, 'rewind')
    .mockRejectedValueOnce(new Error('Provider session is gone'))

  expect(
    await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  ).toMatchObject({ messagesNotMoved: expect.any(String) })
  expect(await exists('second.txt')).toBe(false)
  expect(fixture.latest(id).turns).toHaveLength(2)
  expect(await blocked()).toContain('messages')
  const head = await git('rev-parse', 'HEAD')

  await fixture.run({ action: 'finishGoBack', conversationId: id })
  expect(await git('rev-parse', 'HEAD')).toBe(head)
  expect(fixture.latest(id).turns.map(({ id }) => id)).toEqual([turn1.id])
  expect(fixture.latest(id).earlierAttempts).toMatchObject([
    { version: 2, turns: [{ id: turn2.id }] }
  ])
  expect(await blocked()).toBeNull()
  expect(await fixture.refusal({ action: 'finishGoBack', conversationId: id })).toContain(
    'already moved'
  )
})

test('undoing accepted work needs acceptance and Review again', async () => {
  await writeWithAgent('second.txt', 'two')
  await fixture.review(id)
  expect(await fixture.lifecycle()).toBe('review')
  const { preview } = await fixture.run({
    action: 'previewGoBack',
    conversationId: id,
    target: { version: 1 }
  })
  expect(preview.undoesDelivery).toBe(true)

  await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  expect(await fixture.lifecycle()).toBe('implementing')
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'ready' }
  })

  const { conversation } = await fixture.run({ action: 'finishImplementation', conversationId: id })
  await fixture.finished(conversation!.id, 2)
  expect(await fixture.lifecycle()).toBe('review')
})

test('never overwrites an ignored file, and keeps commits made outside Cubit as a version', async () => {
  await writeWithAgent('settings.local', 'tracked')
  await git('rm', '--cached', 'settings.local')
  await writeFile(join(workspace, '.gitignore'), 'settings.local\n')
  await git('add', '.gitignore')
  await git('commit', '-m', 'Ignore local settings')
  await writeFile(join(workspace, 'settings.local'), 'mine')
  // A folder that ignores itself stays ignored in every version.
  await mkdir(join(workspace, 'cache'), { recursive: true })
  await writeFile(join(workspace, 'cache', '.gitignore'), '*\n')
  await writeFile(join(workspace, 'cache', 'data'), '')

  expect(
    await fixture.run({ action: 'goBack', conversationId: id, target: { version: 2 } })
  ).toMatchObject({
    notRestored: expect.stringContaining('could not restore'),
    output: expect.stringContaining('settings.local')
  })
  expect(await read('settings.local')).toBe('mine')
  expect(fixture.latest(id).turns).toHaveLength(2)

  // Version 1 has no rule for the file, so the next save would commit it.
  expect(
    await fixture.refusal({ action: 'goBack', conversationId: id, target: { version: 1 } })
  ).toContain('does not ignore settings.local')
  expect(await versions()).toHaveLength(3)

  const exclude = resolve(workspace, await git('rev-parse', '--git-path', 'info/exclude'))
  await appendFile(exclude, '\nsettings.local\n')
  await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  expect(await read('settings.local')).toBe('mine')
  expect(await exists('.gitignore')).toBe(false)
  const saved = await versions()
  expect(saved.map(({ number }) => number)).toEqual([1, 2, 3, 4])
  expect(saved[2]).toMatchObject({ message: 'Ignore local settings' })
  expect(fixture.latest(id).earlierAttempts).toMatchObject([{ version: 3 }])
})

test('restores the files again when the version cannot be recorded, and messages when their move cannot', async () => {
  await writeWithAgent('second.txt', 'two')
  jest
    .spyOn(fixture.service.savedVersions, 'record')
    .mockRejectedValueOnce(new Error('State could not be saved'))
  await fixture.refusal({ action: 'goBack', conversationId: id, target: { version: 1 } })
  expect(await read('second.txt')).toBe('two')
  expect(await versions()).toHaveLength(2)
  expect(fixture.latest(id).turns).toHaveLength(2)

  await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  expect(fixture.latest(id).earlierAttempts).toMatchObject([{ version: 2 }])
})

test('a move that changes no files is finished, ends undone Runs, and names nested messages', async () => {
  await writeWithAgent('second.txt', 'two')
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'no changes',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 3)
  const [turn1, turn2, turn3] = fixture.latest(id).turns
  const goBack = (version: number): Promise<unknown> =>
    fixture.run({ action: 'goBack', conversationId: id, target: { version } })
  await goBack(1)
  const [whole] = fixture.latest(id).earlierAttempts
  await fixture.run({ action: 'goBack', conversationId: id, target: { attemptId: whole.id } })

  // Version 2 has the same files, so only the last message moves.
  await goBack(2)
  expect(fixture.latest(id).turns.map(({ id }) => id)).toEqual([turn1.id, turn2.id])
  expect(await blocked()).toBeNull()

  await goBack(1)
  const inner = fixture.latest(id).earlierAttempts.find(({ turns }) => turns[0].id === turn3.id)!
  const { preview } = await fixture.run({
    action: 'previewGoBack',
    conversationId: id,
    target: { attemptId: inner.id }
  })
  expect(preview.returnedTurnIds).toEqual([turn2.id, turn3.id])
})

test('continues the Run of the version and ends the later one', async () => {
  await fixture.run({ action: 'restartMethod', conversationId: id })
  await fixture.finished(id, 2)
  await writeWithAgent('own.txt', 'own')
  const [first, second] = (await fixture.workItem()).implementationRuns
  expect(second).toMatchObject({ status: 'active' })

  await fixture.run({ action: 'goBack', conversationId: id, target: { version: 1 } })
  expect((await fixture.workItem()).implementationRuns).toMatchObject([
    { id: second.id, status: 'cancelled' },
    { id: first.id, status: 'active', finishedAt: null }
  ])
  await writeWithAgent('next.txt', 'next')
  expect((await versions()).at(-1)).toMatchObject({ runId: first.id, files: ['next.txt'] })
})
