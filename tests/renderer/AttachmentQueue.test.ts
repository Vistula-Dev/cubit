import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { DraftStore } from '../../src/main/drafts/DraftStore.ts'
import { LiveDrafts } from '../../src/main/drafts/LiveDrafts.ts'
import { AttachmentQueue } from '../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts'
import { SharedAttachmentList } from '../../src/renderer/src/components/conversations/composer/SharedAttachmentList.ts'
import { TabAttachmentList } from '../../src/renderer/src/components/conversations/composer/TabAttachmentList.ts'
import { SharedDraft } from '../../src/renderer/src/components/workbench/SharedDraft.ts'
import type { ConversationAttachment } from '../../src/shared/conversations.ts'
import type { LiveDraftDocument } from '../../src/shared/liveDrafts.ts'

const document: LiveDraftDocument = {
  kind: 'message',
  id: '22222222-2222-4222-8222-222222222222'
}

/** A file reader that the test finishes by hand. */
class Reader {
  result: string | null = null
  aborted = false
  onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void
  onload?: () => void
  onerror?: () => void
  onabort?: () => void
  readAsDataURL(): void {
    readers.push(this)
  }
  abort(): void {
    this.aborted = true
    this.onabort?.()
  }
  finish(text: string): void {
    this.result = `data:text/plain;base64,${btoa(text)}`
    this.onload?.()
  }
}
let readers: Reader[] = []

/** Lets every pending write and message arrive. */
async function until(condition: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !condition(); attempt++) await delay(5)
  assert.ok(condition())
}

interface Harness {
  /** The queue of one more window that shows the Conversation. */
  openWindow: () => AttachmentQueue
  /** The contents that all windows share. */
  contents: Map<string, ConversationAttachment>
  failWrites: (fail: boolean) => void
}

async function withWindows(run: (harness: Harness) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-attachments-'))
  const original = globalThis.FileReader
  globalThis.FileReader = Reader as unknown as typeof FileReader
  readers = []
  const drafts: SharedDraft[] = []
  const contents: Harness['contents'] = new Map()
  let failing = false
  const main = new LiveDrafts(
    new DraftStore(directory),
    async () => 'Login',
    (draft) => setImmediate(() => drafts.forEach((window) => window.receive(draft)))
  )
  try {
    await run({
      openWindow: () => {
        const id = drafts.length + 1
        const draft = new SharedDraft(document, (request) => main.request(request, id))
        drafts.push(draft)
        void draft.load()
        const queue = new AttachmentQueue(new SharedAttachmentList(draft), {
          read: async (ids) =>
            ids.flatMap((id) => {
              const attachment = contents.get(id)
              return attachment ? [{ id, attachment }] : []
            }),
          write: async (records) => {
            if (failing) throw new Error('Quota exceeded')
            for (const { id, attachment } of records) contents.set(id, attachment)
          }
        })
        queue.start()
        return queue
      },
      contents,
      failWrites: (fail) => {
        failing = fail
      }
    })
    for (const draft of drafts) await draft.flush()
    await main.flush()
  } finally {
    globalThis.FileReader = original
    await rm(directory, { recursive: true, force: true })
  }
}

const file = (name: string): File => new File(['abc'], name, { type: 'text/plain' })
const statuses = (queue: AttachmentQueue): string[] =>
  queue.getSnapshot().map(({ name, status }) => `${name} ${status}`)
const loaded = (queue: AttachmentQueue, count: number): boolean =>
  queue.getSnapshot().filter(({ attachment, status }) => attachment && status === 'ready')
    .length === count

test('a file added in one window shows its progress in the other and can be sent from there', async () => {
  await withWindows(async ({ openWindow }) => {
    const left = openWindow()
    const right = openWindow()
    left.add([file('large.txt')])
    await until(() => readers.length === 1)
    readers[0].onprogress?.({ lengthComputable: true, loaded: 1, total: 3 })
    await until(() => right.getSnapshot()[0]?.progress === 33)
    assert.deepEqual(statuses(right), ['large.txt reading'])
    readers[0].finish('abc')
    await until(() => loaded(right, 1))
    assert.equal(right.getSnapshot()[0].attachment?.data, btoa('abc'))
    assert.equal(await right.getSnapshot()[0].file?.text(), 'abc')
    const taken = await right.take(right.getSnapshot())
    assert.equal(taken.complete, true)
    assert.deepEqual(statuses(right), [])
    await until(() => left.getSnapshot().length === 0)
  })
})

test('a file removed in the other window stops being read and does not return', async () => {
  await withWindows(async ({ openWindow, contents }) => {
    const left = openWindow()
    const right = openWindow()
    left.add([file('removed.txt')])
    await until(() => right.getSnapshot().length === 1 && readers.length === 1)
    await right.remove(right.getSnapshot()[0].id)
    await until(() => readers[0].aborted)
    await left.settled()
    assert.deepEqual([...statuses(left), ...statuses(right)], [])
    assert.equal(contents.size, 0)
  })
})

test('a failed file shows one error everywhere, and the window that has it reads it again', async () => {
  await withWindows(async ({ openWindow }) => {
    const left = openWindow()
    const right = openWindow()
    left.add([file('broken.txt'), file('good.txt')])
    await until(() => readers.length === 2)
    readers[0].onerror?.()
    readers[1].finish('good')
    await until(() => right.getSnapshot()[0]?.status === 'failed' && loaded(right, 1))
    for (const queue of [left, right]) {
      assert.deepEqual(statuses(queue), ['broken.txt failed', 'good.txt ready'])
      assert.equal(queue.getSnapshot()[0].error, 'Could not read broken.txt.')
    }
    right.retry(right.getSnapshot()[0].id)
    await until(() => readers.length === 3)
    readers[2].finish('abc')
    await until(() => loaded(left, 2) && loaded(right, 2))
  })
})

test('two windows that send at once use each file once', async () => {
  await withWindows(async ({ openWindow }) => {
    const left = openWindow()
    const right = openWindow()
    left.add([file('once.txt')])
    await until(() => readers.length === 1)
    readers[0].finish('abc')
    await until(() => loaded(left, 1) && loaded(right, 1))
    const results = await Promise.all([
      left.take(left.getSnapshot()),
      right.take(right.getSnapshot())
    ])
    assert.equal(results.flatMap(({ items }) => items).length, 1)
    assert.deepEqual(results.map(({ complete }) => complete).sort(), [false, true])
  })
})

test('files that could not be sent return once, before newer ones, and are stored again', async () => {
  await withWindows(async ({ openWindow, contents }) => {
    const left = openWindow()
    const right = openWindow()
    left.add([file('first.txt')])
    await until(() => readers.length === 1)
    readers[0].finish('abc')
    await until(() => loaded(left, 1) && loaded(right, 1))
    const { items } = await left.take(left.getSnapshot())
    // A cleanup while the message is being sent deletes what no draft refers to.
    contents.clear()
    await until(() => right.getSnapshot().length === 0)
    right.add([file('newer.txt')])
    await until(() => readers.length === 2)
    readers[1].finish('def')
    left.restore(items)
    await until(() => loaded(left, 2) && loaded(right, 2))
    for (const queue of [left, right])
      assert.deepEqual(statuses(queue), ['first.txt ready', 'newer.txt ready'])
    assert.equal(contents.size, 2)
  })
})

test('a window is settled only once its files are stored for the others', async () => {
  await withWindows(async ({ openWindow, contents }) => {
    const closing = openWindow()
    const other = openWindow()
    closing.add([file('large.txt')])
    await until(() => readers.length === 1)
    let settled = false
    const closed = closing.settled().then(() => (settled = true))
    await delay(20)
    assert.equal(settled, false)
    readers[0].finish('abc')
    await closed
    assert.equal(contents.size, 1)
    await until(() => loaded(other, 1))
  })
})

test('a file that cannot be stored fails and is stored on retry', async () => {
  await withWindows(async ({ openWindow, failWrites }) => {
    const queue = openWindow()
    failWrites(true)
    queue.add([file('note.txt')])
    await until(() => readers.length === 1)
    readers[0].finish('abc')
    await until(() => queue.getSnapshot()[0].status === 'failed')
    assert.match(queue.getSnapshot()[0].error!, /Free disk space/)
    await queue.settled()
    failWrites(false)
    queue.retry(queue.getSnapshot()[0].id)
    await until(() => readers.length === 2)
    readers[1].finish('abc')
    await until(() => loaded(queue, 1))
  })
})

test('limits count the files that other windows added', async () => {
  await withWindows(async ({ openWindow }) => {
    const left = openWindow()
    const right = openWindow()
    left.add(Array.from({ length: 7 }, (_, index) => file(`${index}.txt`)))
    await until(() => right.getSnapshot().length === 7)
    assert.throws(() => right.add([file('a.txt'), file('b.txt')]), /8 files/)
    assert.throws(
      () =>
        right.add([
          new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })
        ]),
      /10 MiB/
    )
    await left.clear()
  })
})

test('the files of a new Conversation stay with its view and move once it exists', async () => {
  await withWindows(async ({ openWindow, contents }) => {
    const values = new Map<string, unknown>()
    const listeners = new Set<() => void>()
    const tab: ConstructorParameters<typeof TabAttachmentList>[0] = {
      getValue: (key) => values.get(key),
      setValue: (key, value) => {
        values.set(
          key,
          typeof value === 'function' ? (value as (v: unknown) => unknown)(values.get(key)) : value
        )
        listeners.forEach((listener) => listener())
      },
      subscribeValues: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
    }
    const open = (): AttachmentQueue => {
      const queue = new AttachmentQueue(new TabAttachmentList(tab), {
        read: async (ids) => ids.map((id) => ({ id, attachment: contents.get(id)! })),
        write: async (records) =>
          records.forEach(({ id, attachment }) => contents.set(id, attachment))
      })
      queue.start()
      return queue
    }
    const own = open()
    own.add([file('kept.txt'), file('unfinished.txt')])
    await until(() => readers.length === 2)
    readers[0].finish('abc')
    await until(() => loaded(own, 1))
    own.stop()
    assert.equal(readers[1].aborted, true)

    const reopened = open()
    await until(() => loaded(reopened, 1))
    assert.deepEqual(statuses(reopened), ['kept.txt ready'])
    const conversation = openWindow()
    const other = openWindow()
    await reopened.moveTo(conversation)
    assert.deepEqual(statuses(reopened), [])
    await until(() => loaded(conversation, 1) && loaded(other, 1))

    // The first message failed after it created the Conversation, which shows the files at once.
    const { items } = await conversation.take(conversation.getSnapshot())
    reopened.restore(items)
    await until(() => conversation.getSnapshot().length === 1)
    await until(() => loaded(conversation, 1) && loaded(other, 1))
    assert.deepEqual(statuses(reopened), [])
  })
})
