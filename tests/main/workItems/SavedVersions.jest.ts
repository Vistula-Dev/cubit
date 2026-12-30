import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getSavedVersions } from '../../../src/shared/workItems/savedVersions.ts'
import { getCompletedWorkItemCommit } from '../../../src/shared/workItems/workItemTimeline.ts'
import { ImplementationFixture, reviewChecks } from '../../support/implementationFixture.ts'
import { waitFor } from '../../support/waitFor.ts'

let fixture: ImplementationFixture

beforeEach(async () => {
  fixture = await ImplementationFixture.create()
})
afterEach(() => fixture.close())
jest.setTimeout(45_000)

test('finished Turns with changes create numbered saved versions while no-change Turns create none', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()

  // Turn 1 wrote implementation.txt -> saved version 1 with diff preserved.
  expect(fixture.latest(id).turns[0].diff).toContain('implementation.txt')
  let versions = getSavedVersions((await fixture.workItem()).timeline)
  expect(versions).toHaveLength(1)
  expect(versions[0]).toMatchObject({
    number: 1,
    commit: await fixture.git(['rev-parse', 'HEAD'], workspace),
    conversationId: id,
    turnId: fixture.latest(id).turns[0].id,
    files: ['implementation.txt'],
    trigger: 'turnFinished'
  })
  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('')
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('2')

  // Turn 2 makes no changes -> no new version or commit.
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'no changes',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 2)
  versions = getSavedVersions((await fixture.workItem()).timeline)
  expect(versions).toHaveLength(1)
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('2')

  // Turn 3 writes second.txt -> saved version 2 with diff preserved.
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'write file second.txt: second version',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 3)
  expect(fixture.latest(id).turns[2].diff).toContain('second.txt')
  versions = getSavedVersions((await fixture.workItem()).timeline)
  expect(versions.map(({ number }) => number)).toEqual([1, 2])
  expect(versions[1]).toMatchObject({
    number: 2,
    commit: await fixture.git(['rev-parse', 'HEAD'], workspace),
    conversationId: id,
    turnId: fixture.latest(id).turns[2].id,
    files: ['second.txt'],
    trigger: 'turnFinished'
  })
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('3')

  // Saved versions alone are not accepted work, cannot be merged or reviewed.
  const item = await fixture.workItem()
  expect(await fixture.lifecycle()).toBe('implementing')
  expect(getCompletedWorkItemCommit(item.timeline)).toBeUndefined()
  expect(item.timeline.some(({ type }) => type === 'implementation_accepted')).toBe(false)
  expect(await fixture.refusal({ action: 'completeReview', conversationId: id })).toBeTruthy()
  expect(await fixture.refusal({ action: 'finalizeReview', conversationId: id })).toBeTruthy()
})

test('stopped and failed Turns do not auto-save and allow saving via saveVersion with the next number', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()

  // Start a Turn that writes partial.txt and pauses until stopped.
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'wait to stop',
    permission: 'allowSafe'
  })
  await waitFor(async () => {
    try {
      return (await readFile(join(workspace, 'partial.txt'), 'utf8')) === 'partial work before stop'
    } catch {
      return false
    }
  })

  // Saving while a Turn is active is refused.
  expect(
    await fixture.service.savedVersions.save({ conversationId: id, trigger: 'user' })
  ).toMatchObject({ notSaved: expect.stringContaining('finish') })

  await fixture.run({ action: 'stop', conversationId: id })
  await fixture.finished(id, 2)

  // Nothing was committed automatically after Stop.
  expect(fixture.latest(id).turns[1].status).toBe('interrupted')
  expect(getSavedVersions((await fixture.workItem()).timeline).map(({ number }) => number)).toEqual(
    [1]
  )
  expect(await fixture.git(['status', '--porcelain'], workspace)).toContain('partial.txt')
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'ready' },
    changeSet: {
      files: expect.arrayContaining([
        expect.objectContaining({ path: 'partial.txt', uncommitted: true })
      ])
    }
  })

  // Explicit saveVersion creates version 2.
  const savedAfterStop = await fixture.run({ action: 'saveVersion', conversationId: id })
  expect(savedAfterStop.saved).toMatchObject({
    number: 2,
    files: ['partial.txt'],
    trigger: 'user'
  })
  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('')
  expect(await fixture.run({ action: 'implementationStatus', conversationId: id })).toMatchObject({
    status: { state: 'ready' },
    changeSet: {
      files: expect.arrayContaining([
        expect.objectContaining({ path: 'partial.txt', uncommitted: false })
      ])
    }
  })

  // A failed Turn also does not auto-save, and saveVersion creates version 3.
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'fail turn',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 3)
  expect(fixture.latest(id).turns[2].status).toBe('failed')
  await writeFile(join(workspace, 'after-fail.txt'), 'partial after fail')
  expect(getSavedVersions((await fixture.workItem()).timeline).map(({ number }) => number)).toEqual(
    [1, 2]
  )
  const savedAfterFail = await fixture.run({ action: 'saveVersion', conversationId: id })
  expect(savedAfterFail.saved).toMatchObject({
    number: 3,
    files: expect.arrayContaining(['after-fail.txt']),
    trigger: 'user'
  })
  expect(getSavedVersions((await fixture.workItem()).timeline).map(({ number }) => number)).toEqual(
    [1, 2, 3]
  )
})

test('a refusing Git hook keeps files unchanged and returns Not saved with its output', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()

  const hooksDir = join(workspace, '..', 'hooks')
  await mkdir(hooksDir, { recursive: true })
  const hookFile = join(hooksDir, 'pre-commit')
  await writeFile(hookFile, '#!/bin/sh\necho "lint check failed on hook" >&2\nexit 1\n', 'utf8')
  await chmod(hookFile, 0o755)
  await fixture.git(['config', 'core.hooksPath', hooksDir], workspace)

  // Finished Turn writes a file, but the hook refuses to commit it.
  await fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'write file hooked.txt: keep my content',
    permission: 'allowSafe'
  })
  await fixture.finished(id, 2)
  expect(getSavedVersions((await fixture.workItem()).timeline)).toHaveLength(1)
  expect(await readFile(join(workspace, 'hooked.txt'), 'utf8')).toBe('keep my content')
  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('?? hooked.txt')

  // Direct saveVersion returns Not saved with hook output and keeps files intact.
  const refused = await fixture.run({ action: 'saveVersion', conversationId: id })
  expect(refused).toMatchObject({
    notSaved: 'Not saved',
    output: expect.stringContaining('lint check failed on hook')
  })
  expect(await readFile(join(workspace, 'hooked.txt'), 'utf8')).toBe('keep my content')
  expect(await fixture.git(['status', '--porcelain'], workspace)).toBe('?? hooked.txt')
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('2')

  // Once the hook passes, saving creates version 2.
  await fixture.git(['config', '--unset', 'core.hooksPath'], workspace)
  const saved = await fixture.run({ action: 'saveVersion', conversationId: id })
  expect(saved.saved).toMatchObject({ number: 2, files: ['hooked.txt'], trigger: 'user' })
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('3')
})

test('falls back to the Work Item name and version number when commit message generation fails', async () => {
  await fixture.setChecks(reviewChecks, 'FAIL_COMMIT_MESSAGE')
  await fixture.implement()
  const workspace = await fixture.workspace()

  const versions = getSavedVersions((await fixture.workItem()).timeline)
  expect(versions).toHaveLength(1)
  expect(versions[0].message).toContain('Yellow interface')
  expect(versions[0].message).toContain('1')
  expect(await fixture.git(['log', '-1', '--format=%s'], workspace)).toBe(versions[0].message)
})

test('beforeSave refusal, repository guards, and per-Work-Item serialization', async () => {
  const id = await fixture.implement()
  const workspace = await fixture.workspace()

  // No changes -> not saved.
  expect(await fixture.run({ action: 'saveVersion', conversationId: id })).toMatchObject({
    notSaved: expect.stringContaining('no changes')
  })

  // beforeSave receives the exact changed files and can refuse with a reason.
  await writeFile(join(workspace, '.env'), 'SECRET=123')
  let inspectedFiles: readonly string[] = []
  const refusedByHook = await fixture.service.savedVersions.save({
    conversationId: id,
    trigger: 'user',
    beforeSave: (files) => {
      inspectedFiles = files
      return 'Refused secret file .env'
    }
  })
  expect(inspectedFiles).toEqual(['.env'])
  expect(refusedByHook).toEqual({ notSaved: 'Refused secret file .env' })
  expect(await fixture.git(['rev-list', '--count', 'HEAD'], workspace)).toBe('2')
  await rm(join(workspace, '.env'))

  // Merge in progress -> not saved.
  const gitDir = resolve(workspace, await fixture.git(['rev-parse', '--git-dir'], workspace))
  await writeFile(join(workspace, 'guard.txt'), 'guard')
  await writeFile(join(gitDir, 'MERGE_HEAD'), await fixture.git(['rev-parse', 'HEAD'], workspace))
  expect(await fixture.run({ action: 'saveVersion', conversationId: id })).toMatchObject({
    notSaved: expect.stringContaining('merge or rebase')
  })
  await rm(join(gitDir, 'MERGE_HEAD'))

  // Another branch -> not saved.
  await fixture.git(['checkout', '-b', 'other-branch'], workspace)
  expect(await fixture.run({ action: 'saveVersion', conversationId: id })).toMatchObject({
    notSaved: expect.stringContaining('Work Item branch')
  })
  await fixture.git(['checkout', 'cubit/yellow-interface'], workspace)

  // Only one save runs at a time, and the next Turn waits for an in-progress save.
  let enteredSave!: () => void
  const saveStarted = new Promise<void>((resolveStarted) => {
    enteredSave = resolveStarted
  })
  let releaseSave!: () => void
  const saveGate = new Promise<void>((resolveGate) => {
    releaseSave = resolveGate
  })
  let activeSaves = 0
  let maxConcurrentSaves = 0
  fixture.beforeSave = async () => {
    activeSaves++
    maxConcurrentSaves = Math.max(maxConcurrentSaves, activeSaves)
    enteredSave()
    await saveGate
    activeSaves--
    return null
  }

  const firstSave = fixture.run({ action: 'saveVersion', conversationId: id })
  await saveStarted
  const secondSave = fixture.run({ action: 'saveVersion', conversationId: id })
  const nextTurn = fixture.run({
    action: 'send',
    conversationId: id,
    prompt: 'write file after-wait.txt: after save',
    permission: 'allowSafe'
  })

  // Turn 2 has not started yet while the save is still in progress.
  expect(fixture.latest(id).turns).toHaveLength(1)

  fixture.beforeSave = undefined
  releaseSave()
  const [firstResult, secondResult] = await Promise.all([firstSave, secondSave])
  expect(maxConcurrentSaves).toBe(1)
  expect(firstResult.saved).toMatchObject({ number: 2, files: ['guard.txt'] })
  expect(secondResult.notSaved).toContain('no changes')

  await nextTurn
  await fixture.finished(id, 2)
  expect(getSavedVersions((await fixture.workItem()).timeline).map(({ number }) => number)).toEqual(
    [1, 2, 3]
  )
})
