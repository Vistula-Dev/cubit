import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { SavedState } from '../../../src/main/persistence/SavedState.ts'
import { conversationRecordSchema } from '../../../src/shared/conversations.ts'
import {
  projectSchema,
  workItemSchema,
  type Project,
  type WorkItemData
} from '../../../src/shared/projects.ts'
import { waitFor } from '../../support/waitFor.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'

function makeProject(id = randomUUID(), name = 'Project'): Project {
  return projectSchema.parse({
    id,
    name,
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: process.cwd()
  })
}

function makeWorkItem(projectId: string, name = 'Task'): WorkItemData {
  return workItemSchema.parse({
    id: randomUUID(),
    projectId,
    name,
    description: '',
    assistanceMode: true,
    ordering: 0,
    timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created.' })]
  })
}

test('attachments keep their names where a path allows it and stay in the folder of their Turn', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-attachment-names-'))
  const persistence = new PersistenceService(directory)
  const names = [
    'startup.log',
    'startup.log',
    '../../escape\\to:here?.txt',
    'line\nbreak.md',
    `${'漢'.repeat(250)}.json`,
    '..'
  ]
  try {
    await persistence.saveAttachments(
      'conversation',
      'turn',
      names.map((name, index) => ({ name, mimeType: 'text/plain', data: btoa(String(index)) }))
    )
    const paths = (await persistence.attachmentPaths('conversation', 'turn')).filter(
      (path) => path !== undefined
    )
    assert.equal(paths.length, names.length)
    for (const [index, path] of paths.entries()) {
      assert.equal(dirname(path), join(directory, 'attachments', 'conversation', 'turn'))
      assert.equal(await readFile(path, 'utf8'), String(index))
      assert.equal(
        await persistence.readAttachment('conversation', 'turn', index),
        btoa(String(index))
      )
    }
    assert.deepEqual(
      paths.slice(0, 4).map((path) => basename(path)),
      ['0-startup.log', '1-startup.log', '2-.._.._escape_to_here_.txt', '3-line_break.md']
    )
    assert.match(basename(paths[4]), /^4-漢+\.json$/)

    // Files are found by their number, so previews of files saved without a name still open.
    await writeFile(join(dirname(paths[0]), '6'), 'old')
    assert.equal(await persistence.readAttachment('conversation', 'turn', 6), btoa('old'))
    await assert.rejects(persistence.readAttachment('conversation', 'turn', 7))
    assert.deepEqual(await persistence.attachmentPaths('conversation', 'missing'), [])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

// Windows refuses to replace a file that is being read.
test('saves succeed while the state is read constantly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-busy-state-'))
  const persistence = new PersistenceService(directory)
  let saving = true
  const readConstantly = async (): Promise<void> => {
    while (saving) {
      assert.equal((await persistence.load()).ok, true)
      await new Promise(setImmediate)
    }
  }
  try {
    const readers = Array.from({ length: 8 }, readConstantly)
    const saves: boolean[] = []
    const project = makeProject()
    for (let save = 0; save < 20; save++)
      saves.push(
        (
          await persistence.update((state) => ({
            ok: true,
            value: { ...state, projects: [{ ...project, name: `Project ${save}` }] }
          }))
        ).ok
      )
    saving = false
    await Promise.all(readers)
    assert.deepEqual(new Set(saves), new Set([true]))
  } finally {
    saving = false
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('serves load and SavedState reads from memory with zero disk reads after initial load and isolates caller mutations', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-cache-reads-'))
  try {
    const writer = new PersistenceService(directory)
    const project = makeProject()
    const item = makeWorkItem(project.id, 'Cached item')
    assert.equal(
      (
        await writer.update((state) => ({
          ok: true,
          value: { ...state, projects: [project], workItems: [item] }
        }))
      ).ok,
      true
    )

    const reader = new PersistenceService(directory)
    const store = new SavedState(reader)
    const readSpy = context.mock.method(fs, 'readFile')
    syncBuiltinESMExports()

    const first = await reader.load()
    assert.equal(first.ok, true)
    assert.equal(readSpy.mock.callCount(), 1)

    // Mutating the returned object must not corrupt the cached state.
    if (first.ok) first.value.workItems[0].name = 'Mutated externally'

    const second = await store.state()
    const loadedItem = await store.item(item.id)
    const loadedProject = await store.project(project.id)
    assert.equal(readSpy.mock.callCount(), 1)
    assert.equal(second.workItems[0].name, 'Cached item')
    assert.equal(loadedItem.name, 'Cached item')
    assert.equal(loadedProject.id, project.id)
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('no-op update and SavedState.updateItem perform zero disk writes and zero onSaved broadcasts', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-noop-writes-'))
  try {
    const persistence = new PersistenceService(directory)
    const store = new SavedState(persistence)
    const project = makeProject()
    const item = makeWorkItem(project.id, 'Stable item')
    await store.update((state) => ({ ...state, projects: [project], workItems: [item] }))

    let broadcasts = 0
    persistence.onSaved(() => {
      broadcasts++
    })
    const renameSpy = context.mock.method(fs, 'rename')
    syncBuiltinESMExports()

    await persistence.update((state) => ({ ok: true, value: state }))
    await persistence.update((state) => ({
      ok: true,
      value: { ...state, workItems: state.workItems.slice() }
    }))
    await store.updateItem(item.id, (current) => current)
    await store.updateItem(randomUUID(), (current) => ({ ...current, name: 'Missing' }))

    assert.equal(renameSpy.mock.callCount(), 0)
    assert.equal(broadcasts, 0)
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('coalesced updates batch rapid non-critical mutations into a single disk write on flush', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-coalesce-writes-'))
  try {
    const persistence = new PersistenceService(directory, undefined, { coalesceMs: 500 })
    const project = makeProject()
    assert.equal((await persistence.load()).ok, true)

    const renameSpy = context.mock.method(fs, 'rename')
    syncBuiltinESMExports()

    for (let i = 0; i < 5; i++) {
      const result = await persistence.update(
        (state) => ({
          ok: true,
          value: { ...state, projects: [{ ...project, name: `Rev ${i}` }] }
        }),
        { coalesce: true }
      )
      assert.equal(result.ok, true)
    }

    // Cache immediately reflects the latest state before disk flush.
    const cached = await persistence.load()
    assert.equal(cached.ok, true)
    if (cached.ok) assert.equal(cached.value.projects[0].name, 'Rev 4')
    assert.equal(renameSpy.mock.callCount(), 0)

    const flushed = await persistence.flush()
    assert.equal(flushed.ok, true)
    assert.equal(renameSpy.mock.callCount(), 1)

    const persisted = JSON.parse(
      await readFile(join(directory, 'persistence', 'app-state.json'), 'utf8')
    )
    assert.equal(persisted.projects[0].name, 'Rev 4')
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a failed save also fails the changes made during it and leaves none of them behind', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-failed-write-'))
  try {
    const persistence = new PersistenceService(directory)
    const add = (project: Project): ReturnType<PersistenceService['update']> =>
      persistence.update((state) => ({
        ok: true,
        value: { ...state, projects: [...state.projects, project] }
      }))
    const kept = makeProject()
    assert.equal((await add(kept)).ok, true)

    // Only the first write fails.
    context.mock.method(fs, 'open').mock.mockImplementationOnce(async () => {
      throw new Error('locked')
    })
    syncBuiltinESMExports()
    const failed = await Promise.all([add(makeProject()), add(makeProject())])
    assert.deepEqual(
      failed.map(({ ok }) => ok),
      [false, false]
    )

    const retried = makeProject()
    assert.equal((await add(retried)).ok, true)
    const reopened = await new PersistenceService(directory).load()
    assert.ok(reopened.ok)
    assert.deepEqual(
      reopened.value.projects.map(({ id }) => id),
      [kept.id, retried.id]
    )
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a failed background save is reported once, waits before retrying and fails the next checkpoint', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-background-write-'))
  const errors = context.mock.method(console, 'error', () => undefined)
  try {
    const persistence = new PersistenceService(directory, undefined, {
      coalesceMs: 1,
      retryMs: 300
    })
    const project = makeProject()
    const checkpoint = (name: string): ReturnType<PersistenceService['update']> =>
      persistence.update(
        (state) => ({ ok: true, value: { ...state, projects: [{ ...project, name }] } }),
        { coalesce: true }
      )
    assert.equal((await persistence.load()).ok, true)
    const open = context.mock.method(fs, 'open', async () => {
      throw new Error('disk full')
    })
    syncBuiltinESMExports()

    assert.equal((await checkpoint('First')).ok, true)
    await waitFor(() => errors.mock.callCount() === 1)
    const attempts = open.mock.callCount()
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(open.mock.callCount(), attempts)
    await waitFor(() => open.mock.callCount() > attempts)
    assert.equal(errors.mock.callCount(), 1)
    assert.equal((await checkpoint('Second')).ok, false)

    open.mock.restore()
    syncBuiltinESMExports()
    assert.equal((await checkpoint('Third')).ok, true)
    assert.equal((await persistence.flush()).ok, true)
    const reopened = await new PersistenceService(directory).load()
    assert.equal(reopened.ok && reopened.value.projects[0].name, 'Third')
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a listener that throws neither fails a save nor hides it from the others', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-listener-'))
  const errors = context.mock.method(console, 'error', () => undefined)
  try {
    const persistence = new PersistenceService(directory)
    let heard = 0
    persistence.onSaved(() => {
      throw new Error('Window is gone.')
    })
    persistence.onSaved(() => {
      heard++
    })
    const saved = await persistence.update((state) => ({
      ok: true,
      value: { ...state, projects: [makeProject()] }
    }))
    assert.equal(saved.ok, true)
    assert.equal(heard, 1)
    assert.equal(errors.mock.callCount(), 1)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('persists and reloads Conversation earlier attempts without losing Turns or messages', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-earlier-attempts-'))
  try {
    const persistence = new PersistenceService(directory)
    const project = makeProject()
    const now = new Date().toISOString()
    const activeTurnId = randomUUID()
    const cutTurnId = randomUUID()
    const attemptId = randomUUID()
    const conversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId: project.id,
      title: 'Rewound conversation',
      titleIsCustom: false,
      turns: [
        {
          id: activeTurnId,
          messages: [
            { id: randomUUID(), role: 'user', content: 'First prompt', createdAt: now },
            { id: randomUUID(), role: 'assistant', content: 'First reply', createdAt: now }
          ],
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now
        }
      ],
      earlierAttempts: [
        {
          id: attemptId,
          createdAt: now,
          afterTurnId: activeTurnId,
          turns: [
            {
              id: cutTurnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Old prompt', createdAt: now },
                { id: randomUUID(), role: 'assistant', content: 'Old reply', createdAt: now }
              ],
              attachmentNames: ['notes.txt'],
              attachmentMimeTypes: ['text/plain'],
              diff: 'diff --git a/a.ts b/a.ts\n',
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now
            }
          ]
        }
      ],
      selectedTurnId: activeTurnId,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null, replayHistory: true }
    })

    const saved = await persistence.update((state) => ({
      ok: true,
      value: { ...state, projects: [project], conversations: [conversation] }
    }))
    assert.equal(saved.ok, true)

    const reloaded = await new PersistenceService(directory).load()
    assert.equal(reloaded.ok, true)
    if (!reloaded.ok) return
    assert.equal(reloaded.value.conversations.length, 1)
    const loadedConversation = reloaded.value.conversations[0]
    assert.deepEqual(loadedConversation.earlierAttempts, conversation.earlierAttempts)
    assert.equal(loadedConversation.provider.replayHistory, true)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})
