import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DraftStore } from '../../../src/main/drafts/DraftStore.ts'
import { MAX_DRAFT_VALUE_BYTES, type Draft } from '../../../src/shared/drafts.ts'

function makeDraft(overrides: Partial<Draft> = {}): Draft {
  return {
    key: 'workItem:new',
    kind: 'workItem',
    title: '',
    value: { title: '', description: 'Incomplete work item without a required title' },
    baseRevision: null,
    updatedAt: '2026-06-01T10:00:00.000Z',
    ...overrides
  }
}

async function withTempDir(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-drafts-'))
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('saved drafts survive a restart, omit values from list, and ignore crash temp files', async () => {
  await withTempDir(async (directory) => {
    const store = new DraftStore(directory)
    const draft = makeDraft({
      key: 'specification:11111111-1111-4111-8111-111111111111',
      kind: 'specification',
      ideaId: '11111111-1111-4111-8111-111111111111',
      attachmentIds: ['att-1'],
      value: { problem: 'Half-written spec', requirements: [] }
    })

    const saved = await store.save(draft)
    assert.deepEqual(saved, { ok: true, draft })
    await store.flush()

    // Simulate a leftover temporary file from an abrupt crash.
    const draftsDirectory = join(directory, 'drafts')
    await writeFile(join(draftsDirectory, '.aborted.tmp'), '{"partial":')
    const files = await readdir(draftsDirectory)
    assert.equal(files.filter((name) => name.endsWith('.json')).length, 1)

    const restarted = new DraftStore(directory)
    assert.deepEqual(await restarted.read(draft.key), draft)
    const listed = await restarted.list()
    assert.equal(listed.length, 1)
    assert.equal('value' in listed[0], false)
    assert.deepEqual(listed[0], {
      key: draft.key,
      kind: draft.kind,
      title: draft.title,
      ideaId: draft.ideaId,
      attachmentIds: draft.attachmentIds,
      baseRevision: draft.baseRevision,
      updatedAt: draft.updatedAt
    })

    // Oversized values (> 2 MB) are rejected before touching disk.
    const oversized = makeDraft({
      key: 'form:oversized',
      value: { text: 'a'.repeat(MAX_DRAFT_VALUE_BYTES + 1) }
    })
    await assert.rejects(() => restarted.save(oversized))
    assert.equal(await restarted.read(oversized.key), null)
  })
})

test('damaged or invalid draft files do not hide valid drafts and can be overwritten', async () => {
  await withTempDir(async (directory) => {
    const store = new DraftStore(directory)
    const valid = makeDraft({ key: 'idea:valid', kind: 'idea', title: 'Valid draft' })
    await store.save(valid)

    // Write a corrupt JSON file, an invalid schema JSON file, and an unreadable directory ending in .json.
    await writeFile(join(store.directory, 'corrupt.json'), '{not valid json')
    await writeFile(join(store.directory, 'wrong-schema.json'), JSON.stringify({ key: 123 }))
    await mkdir(join(store.directory, 'unexpected-dir.json'))

    // Also corrupt the file belonging to a specific key.
    const replaced = makeDraft({ key: 'form:damaged', kind: 'form', title: 'Recovered' })
    await store.save(replaced)
    const files = await readdir(store.directory)
    // Corrupt specifically the file of `replaced` by checking its content first.
    const targetKey = 'form:damaged'
    const allJson = files.filter(
      (name) =>
        name.endsWith('.json') &&
        name !== 'corrupt.json' &&
        name !== 'wrong-schema.json' &&
        name !== 'unexpected-dir.json'
    )
    for (const file of allJson) {
      const content = await readFile(join(store.directory, file), 'utf8')
      if (content.includes(targetKey)) {
        await writeFile(join(store.directory, file), '{"truncated": true')
      }
    }

    const listed = await store.list()
    assert.deepEqual(
      listed.map((item) => item.key),
      [valid.key]
    )
    assert.equal(await store.read(targetKey), null)

    const overwritten = await store.save(replaced)
    assert.deepEqual(overwritten, { ok: true, draft: replaced })
    assert.deepEqual(await store.read(targetKey), replaced)
  })
})

test('refuses older or conflicting saves and returns the newer draft without overwriting it', async () => {
  await withTempDir(async (directory) => {
    const store = new DraftStore(directory)
    const initial = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Initial version' },
      updatedAt: '2026-06-01T10:00:00.000Z'
    })
    assert.deepEqual(await store.save(initial, { expectedUpdatedAt: null }), {
      ok: true,
      draft: initial
    })

    // A save with an older updatedAt is refused and returns the stored newer draft.
    const older = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Stale write' },
      updatedAt: '2026-06-01T09:59:59.000Z'
    })
    assert.deepEqual(await store.save(older), {
      ok: false,
      conflict: true,
      draft: initial
    })
    assert.deepEqual(await store.read(initial.key), initial)

    // Window A and Window B both started from `initial.updatedAt`. Window A saves first.
    const windowA = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Window A edit' },
      updatedAt: '2026-06-01T10:00:05.000Z'
    })
    assert.deepEqual(await store.save(windowA, { expectedUpdatedAt: initial.updatedAt }), {
      ok: true,
      draft: windowA
    })

    // Window B still bases its edit on `initial.updatedAt`, even though its clock is newer.
    const windowB = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Window B edit' },
      updatedAt: '2026-06-01T10:00:09.000Z'
    })
    assert.deepEqual(await store.save(windowB, { expectedUpdatedAt: initial.updatedAt }), {
      ok: false,
      conflict: true,
      draft: windowA
    })
    assert.deepEqual(await store.read(initial.key), windowA)

    // Two windows creating the same key from scratch (expectedUpdatedAt: null) do not overwrite each other.
    const fromScratchB = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Scratch B' },
      updatedAt: '2026-06-01T10:00:12.000Z'
    })
    assert.deepEqual(await store.save(fromScratchB, { expectedUpdatedAt: null }), {
      ok: false,
      conflict: true,
      draft: windowA
    })

    // Saving again with matching expectedUpdatedAt within the same millisecond advances updatedAt monotonically.
    const sameMs = makeDraft({
      key: 'message:conv-1',
      kind: 'message',
      value: { text: 'Window A second edit' },
      updatedAt: windowA.updatedAt
    })
    const savedSameMs = await store.save(sameMs, { expectedUpdatedAt: windowA.updatedAt })
    assert.equal(savedSameMs.ok, true)
    if (savedSameMs.ok) {
      assert.ok(Date.parse(savedSameMs.draft.updatedAt) > Date.parse(windowA.updatedAt))
      assert.deepEqual(savedSameMs.draft.value, sameMs.value)

      // A third save in the same wall-clock millisecond with matching expectedUpdatedAt also succeeds.
      const thirdSameMs = makeDraft({
        key: 'message:conv-1',
        kind: 'message',
        value: { text: 'Window A third edit' },
        updatedAt: windowA.updatedAt
      })
      const savedThird = await store.save(thirdSameMs, {
        expectedUpdatedAt: savedSameMs.draft.updatedAt
      })
      assert.equal(savedThird.ok, true)
      if (savedThird.ok) {
        assert.ok(Date.parse(savedThird.draft.updatedAt) > Date.parse(savedSameMs.draft.updatedAt))
        assert.deepEqual(savedThird.draft.value, thirdSameMs.value)
      }
    }
  })
})

test('remove during an in-flight save prevents the draft from coming back and flush waits for completion', async () => {
  await withTempDir(async (directory) => {
    let releaseWrite: (() => void) | undefined
    let writeStarted: (() => void) | undefined
    const started = new Promise<void>((resolve) => {
      writeStarted = resolve
    })
    const { writeFileAtomically } =
      await import('../../../src/main/persistence/writeFileAtomically.ts')
    const store = new DraftStore(directory, {
      writeFile: async (path, text) => {
        writeStarted?.()
        await new Promise<void>((resolve) => {
          releaseWrite = resolve
        })
        await writeFileAtomically(path, text)
      }
    })

    const draft = makeDraft({ key: 'workItem:clear-race', value: { title: 'Submitted' } })
    const savePromise = store.save(draft)
    await started

    const removePromise = store.remove(draft.key)
    const flushPromise = store.flush()
    let flushedEarly = false
    void flushPromise.then(() => {
      flushedEarly = true
    })
    await Promise.resolve()
    assert.equal(flushedEarly, false)

    releaseWrite?.()
    await Promise.all([savePromise, removePromise, flushPromise])

    assert.equal(await store.read(draft.key), null)
    assert.deepEqual(await store.list(), [])
  })
})

test('emits summaries without values on changes and preserves prior draft when disk write fails', async () => {
  await withTempDir(async (directory) => {
    const { writeFileAtomically } =
      await import('../../../src/main/persistence/writeFileAtomically.ts')
    let failWrites = false
    const store = new DraftStore(directory, {
      writeFile: async (path, text) => {
        if (failWrites) {
          const error = new Error('ENOSPC: no space left on device') as NodeJS.ErrnoException
          error.code = 'ENOSPC'
          throw error
        }
        await writeFileAtomically(path, text)
      }
    })

    const events: unknown[][] = []
    const unsubscribe = store.subscribe((drafts) => {
      events.push(drafts)
    })

    const first = makeDraft({
      key: 'project:new',
      kind: 'project',
      title: 'My Project',
      value: { name: 'My Project', secret: 'not-in-event' },
      updatedAt: '2026-06-01T10:00:00.000Z'
    })
    await store.save(first)
    assert.equal(events.length, 1)
    assert.equal(events[0].length, 1)
    assert.equal('value' in (events[0][0] as Record<string, unknown>), false)

    // Conflict does not emit.
    await store.save({ ...first, updatedAt: '2026-06-01T09:00:00.000Z' })
    assert.equal(events.length, 1)

    // Full disk failure rejects, does not emit, and keeps the previous saved draft intact.
    failWrites = true
    await assert.rejects(
      () =>
        store.save({
          ...first,
          value: { name: 'Failed edit' },
          updatedAt: '2026-06-01T10:00:05.000Z'
        }),
      /ENOSPC/
    )
    assert.equal(events.length, 1)
    assert.deepEqual(await store.read(first.key), first)

    // Removing emits an empty summary list.
    failWrites = false
    await store.remove(first.key)
    assert.equal(events.length, 2)
    assert.deepEqual(events[1], [])

    unsubscribe()
    await store.save(first)
    assert.equal(events.length, 2)
  })
})
