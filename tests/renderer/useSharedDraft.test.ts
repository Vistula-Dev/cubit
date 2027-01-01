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
  finishWork: (window: SharedDraft) => Promise<void> | undefined
  summaries: () => Promise<DraftSummary[]>
  /** Starts the main process again from the files on disk. */
  restart: () => Promise<void>
  /** Delivers what the main process published to the windows. */
  deliver: () => void
  deleteRecord: () => Promise<void>
  failWrites: (fail: boolean) => void
  /** Holds back replies, but not changes, until the returned function runs. */
  holdReplies: () => () => void
  /** Resolves once the main process has handled the requests so far. */
  handled: () => Promise<void>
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
  let held = Promise.resolve()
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
        const window = new SharedDraft(document, async (request): Promise<LiveDraftReply> => {
          const reply = await main.request(request, id)
          await held
          return reply
        })
        windows.push(window)
        ids.set(window, id)
        return window
      },
      loseWindow: async (window) => {
        windows = windows.filter((other) => other !== window)
        await main.release(ids.get(window)!)
      },
      finishWork: (window) => main.finishWork(ids.get(window)!),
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
      },
      holdReplies: () => {
        const { promise, resolve } = Promise.withResolvers<void>()
        held = promise
        return resolve
      },
      handled: async () => {
        await new Promise((resolve) => setImmediate(resolve))
        await main.flush()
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
    assert.deepEqual((await Promise.all(taken)).flatMap(Object.keys), [field])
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
  await withDrafts(async ({ openWindow, finishWork }) => {
    const closing = openWindow()
    const other = openWindow()
    const field = attachmentField('file-1')
    closing.setValue(field, { ...attachment({ status: 'reading' }) }, null)
    await closing.flush()
    assert.equal(finishWork(other), undefined)
    const finished = finishWork(closing)
    assert.ok(finished)
    closing.setValue(field, { ...attachment() }, null)
    await closing.flush()
    await finished
    assert.equal(finishWork(closing), undefined)
  }, conversation)
})

test('a draft that could not be read says so until the main process answers', async () => {
  await withDrafts(async ({ openWindow, deleteRecord }) => {
    await deleteRecord()
    const view = openWindow()
    assert.equal(view.getLoadState(), 'loading')
    await view.load()
    assert.equal(view.getLoadState(), 'failed')
    view.receive({
      document: conversation,
      revision: 0,
      fields: {},
      sending: false,
      returned: {}
    })
    assert.equal(view.getLoadState(), 'loaded')
  }, conversation)
})

/** Types a message, and delivers it to every window. */
async function write(view: SharedDraft, deliver: () => void, text: string): Promise<void> {
  view.setValue('text', text, '')
  await view.flush()
  deliver()
}

test('two views that send at the same moment send the message and its files once', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    const file = attachmentField('file-1')
    left.setValue(file, { ...attachment() }, null)
    await write(left, deliver, '<p>Hello</p>')
    const sent = [left.takeToSend(['text', file]), right.takeToSend(['text', file])]
    assert.deepEqual([...left.fields(), ...right.fields()], [])
    assert.deepEqual(await Promise.all(sent), [{ text: '<p>Hello</p>', [file]: attachment() }, {}])
    deliver()
    assert.deepEqual([left.isSending(), right.isSending()], [true, true])

    // The next message waits until the first one is sent.
    await write(right, deliver, '<p>Next</p>')
    assert.deepEqual(await right.takeToSend(['text']), {})
    await left.endSending()
    deliver()
    assert.deepEqual([left.isSending(), right.isSending()], [false, false])
    assert.equal(left.read('text'), '<p>Next</p>')
  }, conversation)
})

test('a failed message returns once, before text that is being typed in every view', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    await write(left, deliver, '<p>Failed</p>')
    const taking = left.takeToSend(['text'])
    left.setValue('text', '<p>A</p>', '')
    assert.deepEqual(await taking, { text: '<p>Failed</p>' })
    await left.flush()
    deliver()
    assert.equal(right.read('text'), '<p>A</p>')

    // The right window is still typing when the text returns.
    right.setValue('text', '<p>AB</p>', '')
    const typed = right.flush()
    right.setValue('text', '<p>ABC</p>', '')
    await left.putBack('text', '<p>Failed</p>')
    await left.endSending()
    deliver()
    await typed
    right.setValue('text', right.read('text') + '<p>D</p>', '')
    await right.flush()
    deliver()
    for (const view of [left, right]) {
      assert.equal(view.read('text'), '<p>Failed</p><p>ABC</p><p>D</p>')
      assert.deepEqual(view.refusedFields(), [])
    }
  }, conversation)
})

test('text typed without knowing that another window took the message is kept as refused', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    await write(left, deliver, '<p>Hello</p>')
    await left.takeToSend(['text'])
    right.setValue('text', '<p>Hello there</p>', '')
    assert.deepEqual(await right.takeToSend(['text']), {})
    assert.equal(right.read('text'), undefined)
    assert.equal(right.refusedValue('text'), '<p>Hello there</p>')
  }, conversation)
})

test('text that returns on top of a typed edit is not applied to an older one', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    await write(left, deliver, '<p>First</p>')
    await left.takeToSend(['text'])
    deliver()
    left.setValue('text', '<p>Newer</p>', '')
    await left.flush()
    right.setValue('text', '<p>Older</p>', '')
    await left.putBack('text', '<p>First</p>')
    deliver()
    await right.flush()
    assert.equal(right.read('text'), '<p>First</p><p>Newer</p>')
    assert.equal(right.refusedValue('text'), '<p>Older</p>')
  }, conversation)
})

test('a message that cannot be handed over stays in the composer with what was typed since', async () => {
  await withDrafts(async ({ openWindow, deleteRecord }) => {
    const view = openWindow()
    view.setValue('text', '<p>Hello</p>', '')
    await view.flush()
    await deleteRecord()
    const taking = view.takeToSend(['text'])
    assert.equal(view.read('text'), undefined)
    view.setValue('text', '<p>More</p>', '')
    assert.deepEqual(await taking, {})
    assert.equal(view.read('text'), '<p>Hello</p><p>More</p>')
    assert.ok(view.error())
    await view.putBack('text', '<p>Before</p>')
    assert.equal(view.read('text'), '<p>Before</p><p>Hello</p><p>More</p>')
  }, conversation)
})

test('an unsent message survives a restart, and one being sent does not block the next', async () => {
  await withDrafts(async ({ openWindow, deliver, loseWindow, restart }) => {
    const sender = openWindow()
    const other = openWindow()
    await write(sender, deliver, '<p>Hello</p>')
    await sender.takeToSend(['text'])
    deliver()
    assert.equal(other.isSending(), true)
    await loseWindow(sender)
    deliver()
    assert.equal(other.isSending(), false)
    await write(other, deliver, '<p>Unsent</p>')
    await restart()
    const reopened = openWindow()
    await reopened.load()
    assert.equal(reopened.read('text'), '<p>Unsent</p>')
    assert.equal(reopened.isSending(), false)
  }, conversation)
})

test('a closing window waits until its message is sent', async () => {
  await withDrafts(async ({ openWindow, deliver, finishWork }) => {
    const sender = openWindow()
    const other = openWindow()
    await write(sender, deliver, '<p>Hello</p>')
    await sender.takeToSend(['text'])
    assert.equal(finishWork(other), undefined)
    const finished = finishWork(sender)
    assert.ok(finished)
    await sender.endSending()
    await finished
  }, conversation)
})

test('typing is read once it settles, and before anything else uses the text', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const typing = openWindow()
    const other = openWindow()
    let text = ''
    let reads = 0
    const read = (): string => {
      reads++
      return text
    }
    for (const typed of ['<p>H</p>', '<p>He</p>', '<p>Hey</p>']) {
      text = typed
      typing.queueValue('text', read, '')
    }
    assert.equal(reads, 0)
    await typing.flush()
    deliver()
    assert.equal(reads, 1)
    assert.equal(other.read('text'), '<p>Hey</p>')
    text = '<p>Hey you</p>'
    typing.queueValue('text', read, '')
    assert.deepEqual(await typing.takeToSend(['text']), { text: '<p>Hey you</p>' })
  }, conversation)
})

test('typing continues when a newer change arrives before the reply to an earlier edit', async () => {
  await withDrafts(async ({ openWindow, deliver, holdReplies, handled }) => {
    const sender = openWindow()
    const typing = openWindow()
    await write(sender, deliver, '<p>Failed</p>')
    await sender.takeToSend(['text'])
    deliver()
    // Like an editor, this shows every text of the draft that it did not write itself.
    let editor = ''
    let known = ''
    const read = (): string => (known = editor)
    typing.subscribe(() => {
      const text = (typing.read('text') ?? '') as string
      if (text !== known) editor = known = text
    })
    editor = '<p>new</p>'
    typing.queueValue('text', read, '')
    const release = holdReplies()
    const sent = typing.flush()
    const returned = sender.putBack('text', '<p>Failed</p>')
    await handled()
    deliver()
    editor = editor.replace('new', 'newx')
    typing.queueValue('text', read, '')
    release()
    await Promise.all([sent, returned])
    await typing.flush()
    deliver()
    assert.equal(editor, '<p>Failed</p><p>newx</p>')
    assert.equal(sender.read('text'), '<p>Failed</p><p>newx</p>')
  }, conversation)
})

test('a change of one field keeps the values of the others, so that only its readers redraw', async () => {
  await withDrafts(async ({ openWindow, deliver }) => {
    const left = openWindow()
    const right = openWindow()
    left.setValue('branch', { branch: 'spike' }, null)
    await left.flush()
    deliver()
    const branch = right.read('branch')
    left.setValue('text', '<p>Hello</p>', '')
    await left.flush()
    // Each update arrives in the window as a copy.
    right.receive({
      document: conversation,
      revision: 99,
      fields: {
        branch: { value: { branch: 'spike' }, base: null },
        text: { value: '<p>Hello</p>', base: '' }
      },
      sending: false,
      returned: {}
    })
    assert.equal(right.read('branch'), branch)
  }, conversation)
})
