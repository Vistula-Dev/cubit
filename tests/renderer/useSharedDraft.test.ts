import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DraftStore } from '../../src/main/drafts/DraftStore.ts'
import { LiveDrafts } from '../../src/main/drafts/LiveDrafts.ts'
import { SharedDraft } from '../../src/renderer/src/components/workbench/SharedDraft.ts'
import type { DraftSummary } from '../../src/shared/drafts.ts'
import type { LiveDraftDocument, LiveDraftReply } from '../../src/shared/liveDrafts.ts'
import { attachmentField, type DraftAttachment } from '../../src/shared/draftAttachments.ts'

const workItem: LiveDraftDocument = {
  kind: 'workItem',
  id: '11111111-1111-4111-8111-111111111111'
}

const conversation: LiveDraftDocument = {
  kind: 'message',
  id: '22222222-2222-4222-8222-222222222222'
}

const attachment = (changes: Partial<DraftAttachment> = {}): DraftAttachment => ({
  name: 'note.txt',
  size: 3,
  mimeType: 'text/plain',
  status: 'ready',
  progress: 100,
  remainingSeconds: null,
  error: null,
  retryable: false,
  position: 1,
  ...changes
})

interface Harness {
  /** A window's copy of the draft, connected to the main process. */
  openWindow: () => SharedDraft
  /** The window goes away without a chance to report anything. */
  loseWindow: (window: SharedDraft) => Promise<void>
  finishReading: (window: SharedDraft) => Promise<void> | undefined
  summaries: () => Promise<DraftSummary[]>
  /** Starts the main process again from the files on disk. */
  restart: () => Promise<void>
  /** Delivers what the main process published to the windows. */
  deliver: () => void
  deleteRecord: () => Promise<void>
  failWrites: (fail: boolean) => void
}

async function withDrafts(
  run: (harness: Harness) => Promise<void>,
  document: LiveDraftDocument = workItem
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-live-drafts-'))
  let windows: SharedDraft[] = []
  let events: (() => void)[] = []
  let recordExists = true
  let failing = false
  let lastWindow = 0
  const ids = new Map<SharedDraft, number>()
  let store: DraftStore
  const start = (): LiveDrafts => {
    const { writeFile } = new DraftStore(directory) as unknown as {
      writeFile: (path: string, text: string) => Promise<void>
    }
    store = new DraftStore(directory, {
      writeFile: async (path, text) => {
        if (failing) throw new Error('Disk full')
        await writeFile(path, text)
      }
    })
    return new LiveDrafts(
      store,
      async () => (recordExists ? 'Fix login' : null),
      (draft) => events.push(() => windows.forEach((window) => window.receive(draft)))
    )
  }
  let main = start()
  try {
    await run({
      openWindow: () => {
        const id = ++lastWindow
        const window = new SharedDraft(document, (request): Promise<LiveDraftReply> =>
          main.request(request, id)
        )
        windows.push(window)
        ids.set(window, id)
        return window
      },
      loseWindow: async (window) => {
        windows = windows.filter((other) => other !== window)
        await main.release(ids.get(window)!)
      },
      finishReading: (window) => main.finishReading(ids.get(window)!),
      summaries: () => store.list(),
      restart: async () => {
        await main.flush()
        windows = []
        events = []
        main = start()
      },
      deliver: () => events.splice(0).forEach((event) => event()),
      deleteRecord: async () => {
        recordExists = false
        await main.remove(document)
      },
      failWrites: (fail) => {
        failing = fail
      }
    })
    await main.flush()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('edits of different fields in two windows combine and survive a restart', async () => {
  await withDrafts(async ({ openWindow, deliver, restart }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'Fix sign-in', 'Fix login')
    assert.equal(left.read('name'), 'Fix sign-in')
    right.setValue('description', '<p>Steps</p>', '')
    await Promise.all([left.flush(), right.flush()])
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Fix sign-in')
      assert.equal(view.read('description'), '<p>Steps</p>')
      assert.deepEqual(view.refusedFields(), [])
    }
    await restart()
    const reopened = openWindow()
    await reopened.load()
    assert.equal(reopened.read('name'), 'Fix sign-in')
    assert.equal(reopened.read('description'), '<p>Steps</p>')
  })
})

test('typing during a send is sent in order and is never refused by its own earlier text', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const typing = openWindow()
    const reading = openWindow()
    typing.setValue('name', 'F', 'Fix login')
    const sent = typing.flush()
    typing.setValue('name', 'Fi', 'Fix login')
    deliver()
    assert.equal(typing.read('name'), 'Fi')
    typing.setValue('name', 'Fix', 'Fix login')
    await sent
    deliver()
    assert.equal(typing.read('name'), 'Fix')
    assert.deepEqual(typing.refusedFields(), [])
    assert.equal(reading.read('name'), 'Fix')
  })
})

test('an edit based on an old revision is refused, and its text stays available', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const first = openWindow()
    const second = openWindow()
    first.setValue('name', 'First', 'Fix login')
    await first.flush()
    // The second window edits before it receives the first window's revision.
    second.setValue('name', 'Second', 'Fix login')
    deliver()
    assert.equal(second.read('name'), 'Second')
    await second.flush()
    assert.equal(second.read('name'), 'First')
    assert.deepEqual(second.refusedFields(), ['name'])
    assert.equal(second.refusedValue('name'), 'Second')

    second.setValue('name', second.refusedValue('name')!, 'Fix login')
    second.dismissRefused('name')
    await second.flush()
    deliver()
    assert.equal(first.read('name'), 'Second')
    assert.deepEqual(second.refusedFields(), [])
  })
})

test('a save clears only the text it stored and later typing stays unsaved', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'Saved', 'Fix login')
    left.setValue('description', '<p>Saved</p>', '')
    await left.save(async () => {
      await left.flush()
      left.setValue('name', 'Saved and more', 'Fix login')
      await left.saved({ name: 'Saved', description: '<p>Saved</p>' })
      return null
    })
    await left.flush()
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Saved and more')
      assert.equal(view.read('description'), undefined)
    }
    assert.deepEqual(left.refusedFields(), [])
  })
})

test('text typed back to the old value during a save is kept as an edit', async () => {
  await withDrafts(async ({ openWindow }) => {
    const view = openWindow()
    view.setValue('name', 'New', 'Old')
    await view.save(async () => {
      await view.flush()
      view.setValue('name', 'Old', 'Old')
      await view.saved({ name: 'New' })
      return null
    })
    assert.equal(view.read('name'), 'Old')
  })
})

test('a draft keeps the saved value its editing started from', async () => {
  await withDrafts(async ({ openWindow }) => {
    const view = openWindow()
    view.setValue('name', 'M', 'Old')
    // Another writer changes the record between two keystrokes.
    view.setValue('name', 'Mine', 'Theirs')
    assert.equal(view.base('name'), 'Old')
    await view.flush()
    view.setValue('name', 'Mine too', 'Theirs')
    await view.flush()
    assert.equal(view.base('name'), 'Old')
  })
})

test('text typed in any view during a save starts from what that save stored', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'Saved', 'Old')
    await left.flush()
    deliver()
    await left.save(async () => {
      right.setValue('name', 'Saved and more', 'Old')
      await left.saved({ name: 'Saved' })
      return null
    })
    await right.flush()
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Saved and more')
      assert.equal(view.base('name'), 'Saved')
    }
  })
})

test('returning to the saved value or discarding leaves no draft in any window', async () => {
  await withDrafts(async ({ openWindow, deliver, restart }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'Changed', 'Fix login')
    await left.flush()
    left.setValue('name', 'Fix login', 'Fix login')
    left.setValue('description', '<p>Gone</p>', '')
    await left.flush()
    deliver()
    assert.equal(right.read('name'), undefined)
    assert.equal(right.read('description'), '<p>Gone</p>')
    await right.discard()
    deliver()
    assert.equal(left.read('description'), undefined)
    await restart()
    const reopened = openWindow()
    await reopened.load()
    assert.equal(reopened.read('description'), undefined)
  })
})

test('a failed write reports the error and keeps the text in every window', async () => {
  await withDrafts(async ({ openWindow, deliver, failWrites }) => {
    const left = openWindow()
    const right = openWindow()
    failWrites(true)
    left.setValue('name', 'Kept', 'Fix login')
    await left.flush()
    deliver()
    assert.match(left.error()!, /disk space/)
    assert.equal(left.read('name'), 'Kept')
    assert.equal(right.read('name'), 'Kept')
    failWrites(false)
    left.setValue('name', 'Kept too', 'Fix login')
    await left.flush()
    assert.equal(left.error(), null)
  })
})

test('a deleted record keeps no draft and accepts no late edit', async () => {
  await withDrafts(async ({ openWindow, deleteRecord, restart }) => {
    const view = openWindow()
    view.setValue('name', 'Late', 'Fix login')
    await view.flush()
    await deleteRecord()
    view.setValue('name', 'Later', 'Fix login')
    await view.flush()
    assert.ok(view.error())
    await restart()
    const reopened = openWindow()
    await reopened.load()
    assert.equal(reopened.read('name'), undefined)
  })
})

test('only one of two windows that take the same file gets it, and it leaves both', async () => {
  await withDrafts(async ({ openWindow, deliver, summaries }) => {
    const left = openWindow()
    const right = openWindow()
    const field = attachmentField('file-1')
    left.setValue(field, { ...attachment() }, null)
    await left.flush()
    deliver()
    assert.deepEqual(right.fields(), [field])
    assert.deepEqual((await summaries())[0].attachmentIds, ['file-1'])
    assert.equal((await summaries())[0].conversationId, conversation.id)
    const taken = [left.take([field]), right.take([field])]
    assert.deepEqual(left.fields(), [])
    assert.deepEqual(right.fields(), [])
    assert.deepEqual((await Promise.all(taken)).flat(), [field])
    deliver()
    assert.deepEqual([...left.fields(), ...right.fields()], [])
    assert.deepEqual(await summaries(), [])
  }, conversation)
})

test('progress sent after another window removed the file does not bring it back', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const reading = openWindow()
    const removing = openWindow()
    const field = attachmentField('file-1')
    reading.setValue(field, { ...attachment({ status: 'reading', progress: 10 }) }, null)
    await reading.flush()
    deliver()
    await removing.take([field])
    reading.setValue(field, { ...attachment({ status: 'reading', progress: 20 }) }, null)
    await reading.flush()
    deliver()
    assert.deepEqual([...reading.fields(), ...removing.fields()], [])
  }, conversation)
})

test('files of a lost window or an earlier run cannot be retried, and stored files stay ready', async () => {
  await withDrafts(async ({ openWindow, deliver, loseWindow, restart }) => {
    const reading = openWindow()
    const other = openWindow()
    const unfinished = attachment({ status: 'reading', progress: 10 })
    reading.setValue(attachmentField('stored'), { ...attachment() }, null)
    reading.setValue(attachmentField('lost'), { ...unfinished }, null)
    other.setValue(attachmentField('later'), { ...unfinished }, null)
    await reading.flush()
    await other.flush()
    await loseWindow(reading)
    deliver()
    const state = (draft: SharedDraft, id: string): unknown[] => {
      const { status, error, retryable } = draft.read(attachmentField(id)) as DraftAttachment
      return [status, error, retryable]
    }
    const interrupted = ['failed', 'note.txt was not read completely. Attach it again.', false]
    assert.deepEqual(state(other, 'stored'), ['ready', null, false])
    assert.deepEqual(state(other, 'lost'), interrupted)
    assert.deepEqual(state(other, 'later'), ['reading', null, false])
    await restart()
    const reopened = openWindow()
    await reopened.load()
    assert.deepEqual(state(reopened, 'stored'), ['ready', null, false])
    assert.deepEqual(state(reopened, 'later'), interrupted)
  }, conversation)
})

test('a closing window waits for its own files, and not for those of other windows', async () => {
  await withDrafts(async ({ openWindow, finishReading }) => {
    const closing = openWindow()
    const other = openWindow()
    const field = attachmentField('file-1')
    closing.setValue(field, { ...attachment({ status: 'reading' }) }, null)
    await closing.flush()
    assert.equal(finishReading(other), undefined)
    const finished = finishReading(closing)
    assert.ok(finished)
    closing.setValue(field, { ...attachment() }, null)
    await closing.flush()
    await finished
    assert.equal(finishReading(closing), undefined)
  }, conversation)
})

test('a draft that could not be read says so until the main process answers', async () => {
  await withDrafts(async ({ openWindow, deleteRecord }) => {
    await deleteRecord()
    const view = openWindow()
    assert.equal(view.getLoadState(), 'loading')
    await view.load()
    assert.equal(view.getLoadState(), 'failed')
    view.receive({ document: conversation, revision: 0, fields: {} })
    assert.equal(view.getLoadState(), 'loaded')
  }, conversation)
})
