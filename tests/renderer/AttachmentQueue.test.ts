import { strict as assert } from 'node:assert'
import test from 'node:test'
import { AttachmentQueue } from '../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts'

test('attachments report progress, fail independently, retain files for retry, and reserve limits', () => {
  const readers: Reader[] = []
  class Reader {
    result: string | null = null
    onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void
    onload?: () => void
    onerror?: () => void
    readAsDataURL(): void {
      readers.push(this)
    }
    aborted = false
    abort(): void {
      this.aborted = true
    }
  }
  const original = globalThis.FileReader
  globalThis.FileReader = Reader as unknown as typeof FileReader
  try {
    const queue = new AttachmentQueue()
    const first = new File(['abc'], 'first.txt', { type: 'text/plain' })
    queue.add([first, new File(['def'], 'second.txt')])
    readers[0].onprogress?.({ lengthComputable: true, loaded: 1, total: 3 })
    assert.equal(queue.getSnapshot()[0].progress, 33)
    readers[0].onerror?.()
    readers[1].result = 'data:;base64,ZGVm'
    readers[1].onload?.()
    assert.deepEqual(
      queue.getSnapshot().map(({ status }) => status),
      ['failed', 'ready']
    )
    assert.equal(queue.getSnapshot()[0].file, first)
    queue.retry(queue.getSnapshot()[0].id)
    readers[2].result = 'data:text/plain;base64,YWJj'
    readers[2].onload?.()
    assert.equal(queue.getSnapshot()[0].attachment?.data, 'YWJj')
    queue.add(Array.from({ length: 6 }, (_, index) => new File(['x'], `${index}.txt`)))
    assert.throws(() => queue.add([new File(['x'], 'extra.txt')]), /8 files/)
    assert.equal(queue.getSnapshot().length, 8)
    queue.clear()
    assert.equal(readers[3].aborted, true)
    readers[3].onload?.()
    assert.equal(queue.getSnapshot().length, 0)
    assert.throws(
      () =>
        queue.add([
          new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' })
        ]),
      /10 MiB/
    )
    queue.add([new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large')])
    assert.equal(queue.getSnapshot().length, 1)
    queue.clear()
  } finally {
    globalThis.FileReader = original
  }
})

test('restored attachments keep their storage identifiers and file data', async () => {
  const attachment = { name: 'note.txt', mimeType: 'text/plain', data: 'YWJj' }
  const queue = new AttachmentQueue()
  queue.restore([{ id: 'stored-id', attachment }])
  const [item] = queue.getSnapshot()
  assert.equal(item.id, 'stored-id')
  assert.equal(await item.file.text(), 'abc')
  assert.deepEqual(item.attachment, attachment)
})
