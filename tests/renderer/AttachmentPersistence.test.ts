import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import {
  AttachmentPersistence,
  type AttachmentSaveState
} from '../../src/renderer/src/components/conversations/composer/AttachmentPersistence.ts'
import {
  AttachmentQueue,
  type QueuedAttachment
} from '../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts'
import type { StoredAttachment } from '../../src/renderer/src/components/workbench/workbenchStorage.ts'

const record = (id: string): StoredAttachment => ({
  id,
  attachment: { name: `${id}.txt`, mimeType: 'text/plain', data: 'YWJj' }
})

const queued = (id: string): QueuedAttachment[] => new AttachmentQueue([record(id)]).getSnapshot()

interface Harness {
  queue: AttachmentQueue
  persistence: AttachmentPersistence
  writes: { ids: string[]; resolve: () => void; reject: (error: Error) => void }[]
  references: string[][]
  states: AttachmentSaveState[]
}

function start(restored: string[] = [], unread: string[] = []): Harness {
  const queue = new AttachmentQueue(restored.map(record))
  const writes: Harness['writes'] = []
  const references: string[][] = []
  const states: AttachmentSaveState[] = []
  const persistence = new AttachmentPersistence(queue, {
    restored,
    unread,
    write: (records) =>
      new Promise((resolve, reject) =>
        writes.push({ ids: records.map(({ id }) => id), resolve, reject })
      ),
    saveReferences: (ids) => references.push(ids),
    onState: (state) => states.push(state)
  })
  persistence.start()
  return { queue, persistence, writes, references, states }
}

test('each attachment is written once and referenced only after it is stored', async () => {
  const { queue, writes, references, states } = start(['a'])
  queue.restore(queued('b'))
  queue.restore(queued('c'))
  assert.deepEqual(
    writes.map(({ ids }) => ids),
    [['b'], ['c']]
  )
  assert.deepEqual(references, [])
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references, [['b', 'a']])
  assert.deepEqual(states.at(-1), { saving: ['c'], failed: [] })
  writes[1].resolve()
  await setImmediate()
  assert.deepEqual(references.at(-1), ['c', 'b', 'a'])
  assert.deepEqual(states.at(-1), { saving: [], failed: [] })
  queue.remove('b')
  assert.deepEqual(references.at(-1), ['c', 'a'])
  assert.equal(writes.length, 2)
})

test('discarded attachments leave the tab at once, even when their write finishes later', async () => {
  const { queue, writes, references } = start(['a'])
  queue.restore(queued('b'))
  queue.clear()
  assert.deepEqual(references.at(-1), [])
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references.at(-1), [])
})

test('a failed write recovers when its file is removed and is retried on the next change', async () => {
  const { queue, writes, references, states } = start()
  queue.restore(queued('a'))
  writes[0].reject(new Error('Quota exceeded'))
  await setImmediate()
  assert.deepEqual(states.at(-1), { saving: [], failed: ['a'] })
  queue.restore(queued('b'))
  assert.deepEqual(writes[1].ids, ['b', 'a'])
  writes[1].reject(new Error('Quota exceeded'))
  await setImmediate()
  queue.clear()
  assert.deepEqual(states.at(-1), { saving: [], failed: [] })
  assert.deepEqual(references, [])
})

test('a write that finishes after the view closes still saves its reference', async () => {
  const { queue, persistence, writes, references } = start([], ['unread'])
  queue.restore(queued('a'))
  persistence.stop()
  queue.clear()
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references, [['unread', 'a']])
})

test('files that could not be sent are referenced again after the view closes', () => {
  const { queue, persistence, writes, references } = start(['a'])
  const taken = queue.getSnapshot()
  queue.clear()
  persistence.stop()
  queue.restore(taken)
  persistence.persist()
  assert.deepEqual(references, [[], ['a']])
  assert.equal(writes.length, 0)
})

test('a failed write is tried again on request, without another change to the files', async () => {
  const { queue, persistence, writes, references, states } = start()
  queue.restore(queued('a'))
  writes[0].reject(new Error('Quota exceeded'))
  await setImmediate()
  persistence.retry()
  assert.deepEqual(states.at(-1), { saving: ['a'], failed: [] })
  writes[1].resolve()
  await setImmediate()
  assert.deepEqual(states.at(-1), { saving: [], failed: [] })
  assert.deepEqual(references, [['a']])
})
