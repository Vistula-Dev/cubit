import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DraftStore } from '../../src/main/drafts/DraftStore.ts'
import { LiveDrafts } from '../../src/main/drafts/LiveDrafts.ts'
import { SharedDraft } from '../../src/renderer/src/components/workbench/SharedDraft.ts'
import type { LiveDraftDocument, LiveDraftReply } from '../../src/shared/liveDrafts.ts'

const document: LiveDraftDocument = {
  kind: 'workItem',
  id: '11111111-1111-4111-8111-111111111111'
}

interface Harness {
  /** A window's copy of the draft, connected to the main process. */
  openWindow: () => SharedDraft
  /** Starts the main process again from the files on disk. */
  restart: () => Promise<void>
  /** Delivers what the main process published to the windows. */
  deliver: () => void
  deleteRecord: () => Promise<void>
  failWrites: (fail: boolean) => void
}

async function withDrafts(run: (harness: Harness) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-live-drafts-'))
  let windows: SharedDraft[] = []
  let events: (() => void)[] = []
  let recordExists = true
  let failing = false
  const start = (): LiveDrafts => {
    const { writeFile } = new DraftStore(directory) as unknown as {
      writeFile: (path: string, text: string) => Promise<void>
    }
    const store = new DraftStore(directory, {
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
        const window = new SharedDraft(document, (request): Promise<LiveDraftReply> =>
          main.request(request)
        )
        windows.push(window)
        return window
      },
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

test('undo in one window takes back the edit of another window and redo returns it', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    const saved = (): Record<string, string> => ({ name: 'Fix login', description: '' })
    left.setValue('name', 'Fix sign-in', 'Fix login')
    await left.flush()
    deliver()
    right.setValue('description', '<p>Steps</p>', '')
    await right.flush()
    deliver()
    assert.equal(left.canStep('undo', ['description']), true)
    await left.step('undo', saved)
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Fix sign-in')
      assert.equal(view.read('description'), undefined)
      assert.equal(view.canStep('redo', ['description']), true)
    }
    await right.step('redo', saved)
    deliver()
    for (const view of [left, right]) assert.equal(view.read('description'), '<p>Steps</p>')
  })
})

test('undo includes typing that was not sent yet', async () => {
  await withDrafts(async ({ openWindow }) => {
    const view = openWindow()
    assert.equal(view.canStep('undo', ['name']), false)
    view.setValue('name', 'Typed', 'Fix login')
    assert.equal(view.canStep('undo', ['name']), true)
    await view.step('undo', () => ({ name: 'Fix login' }))
    assert.equal(view.read('name'), undefined)
    assert.equal(view.canStep('undo', ['name']), false)
    assert.deepEqual(view.refusedFields(), [])
  })
})

test('undo during a save waits for it and leaves the older text unsaved', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    let record = 'Old'
    left.setValue('name', 'New', record)
    const saving = left.save(async () => {
      await left.flush()
      record = 'New'
      await left.saved({ name: 'New' })
      return null
    })
    await left.step('undo', () => ({ name: record }))
    await saving
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Old')
      assert.equal(view.base('name'), 'New')
    }
    assert.equal(record, 'New')
    await right.step('redo', () => ({ name: record }))
    deliver()
    assert.equal(left.read('name'), undefined)
  })
})

test('undo in one window is not lost when another window finishes saving', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'New', 'Old')
    await left.save(async () => {
      await left.flush()
      deliver()
      await right.step('undo', () => ({ name: 'Old' }))
      await left.saved({ name: 'New' })
      return null
    })
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('name'), 'Old')
      assert.equal(view.base('name'), 'New')
    }
  })
})

test('text that was undone and redone is saved like any other edit', async () => {
  await withDrafts(async ({ openWindow }) => {
    const view = openWindow()
    view.setValue('name', 'New', 'Old')
    await view.step('undo', () => ({ name: 'Old' }))
    await view.step('redo', () => ({ name: 'Old' }))
    assert.equal(view.read('name'), 'New')
    await view.saved({ name: 'New' })
    assert.equal(view.read('name'), undefined)
  })
})

test('discarding a draft leaves nothing to undo', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('name', 'Changed', 'Fix login')
    await left.flush()
    deliver()
    await right.discard()
    deliver()
    for (const view of [left, right]) assert.equal(view.canStep('undo', ['name']), false)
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
