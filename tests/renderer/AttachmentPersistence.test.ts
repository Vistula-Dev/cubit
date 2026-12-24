import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import {
  AttachmentPersistence,
  type AttachmentSaveState
} from '../../src/renderer/src/components/conversations/composer/AttachmentPersistence.ts'
import { AttachmentQueue } from '../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts'
import type { StoredAttachment } from '../../src/renderer/src/components/workbench/workbenchStorage.ts'

const record = (id: string): StoredAttachment => ({
  id,
  attachment: { name: `${id}.txt`, mimeType: 'text/plain', data: 'YWJj' }
})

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
  queue.restore([record('b')])
  queue.restore([record('c')])
  assert.deepEqual(
    writes.map(({ ids }) => ids),
    [['b'], ['c']]
  )
  assert.deepEqual(references, [])
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references, [['b', 'a']])
  assert.equal(states.at(-1), 'saving')
  writes[1].resolve()
  await setImmediate()
  assert.deepEqual(references.at(-1), ['c', 'b', 'a'])
  assert.equal(states.at(-1), 'saved')
  queue.remove('b')
  assert.deepEqual(references.at(-1), ['c', 'a'])
  assert.equal(writes.length, 2)
})

test('discarded attachments leave the tab at once, even when their write finishes later', async () => {
  const { queue, writes, references } = start(['a'])
  queue.restore([record('b')])
  queue.clear()
  assert.deepEqual(references.at(-1), [])
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references.at(-1), [])
})

test('a failed write recovers when its file is removed and is retried on the next change', async () => {
  const { queue, writes, references, states } = start()
  queue.restore([record('a')])
  writes[0].reject(new Error('Quota exceeded'))
  await setImmediate()
  assert.equal(states.at(-1), 'failed')
  queue.restore([record('b')])
  assert.deepEqual(writes[1].ids, ['b', 'a'])
  writes[1].reject(new Error('Quota exceeded'))
  await setImmediate()
  queue.clear()
  assert.equal(states.at(-1), 'saved')
  assert.deepEqual(references, [])
})

test('a write that finishes after the view closes still saves its reference', async () => {
  const { queue, persistence, writes, references } = start([], ['unread'])
  queue.restore([record('a')])
  persistence.stop()
  queue.clear()
  writes[0].resolve()
  await setImmediate()
  assert.deepEqual(references, [['unread', 'a']])
})
