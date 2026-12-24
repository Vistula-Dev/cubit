import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import { ConversationSubscriptions } from '../../../src/main/conversations/ConversationSubscriptions.ts'
import type { TrustedIpc } from '../../../src/main/TrustedIpc.ts'
import { conversationSchema, conversationReplySchema } from '../../../src/shared/conversations.ts'
import { projectReplySchema } from '../../../src/shared/projects.ts'
import { ideaReplySchema } from '../../../src/shared/ideas/ideas.ts'

test('only subscribed windows receive details and streams, including after reload', () => {
  const windows = [new EventEmitter(), new EventEmitter()].map(
    (webContents) => ({ webContents }) as unknown as BrowserWindow
  )
  const sent: string[][] = [[], []]
  let update!: (input: unknown, window: BrowserWindow) => unknown
  const ipc: Pick<TrustedIpc, 'handle' | 'broadcast'> = {
    handle(channel, handler) {
      assert.equal(channel, 'conversations:subscription')
      update = handler
    },
    broadcast(channel, payload, interested) {
      if (channel === 'conversations:summary')
        assert.equal(Object.hasOwn(payload as object, 'turns'), false)
      windows.forEach((window, i) => {
        if (!interested || interested(window)) sent[i].push(channel)
      })
    }
  }
  const subscriptions = new ConversationSubscriptions(ipc)
  const now = new Date().toISOString()
  const conversation = conversationSchema.parse({
    id: randomUUID(),
    title: 'Chat',
    titleIsCustom: false,
    createdAt: now,
    updatedAt: now,
    projectId: null,
    provider: { threadId: null, turnId: null },
    selectedTurnId: null,
    turns: [],
    status: 'idle',
    error: null
  })
  const conversationId = conversation.id
  const stream = { conversationId, turnId: randomUUID(), revision: 1, append: true, text: 'hello' }
  assert.throws(() => update({ conversationId: 'bad', subscribe: true }, windows[0]))
  update({ conversationId, subscribe: true }, windows[0])
  update({ conversationId, subscribe: true }, windows[0])
  update({ conversationId, subscribe: false }, windows[0])
  update({ conversationId: randomUUID(), subscribe: true }, windows[1])
  subscriptions.emit({ conversation })
  subscriptions.stream(stream)
  assert.deepEqual(sent, [
    ['conversations:summary', 'conversations:event', 'conversations:stream'],
    ['conversations:summary']
  ])
  update({ conversationId, subscribe: false }, windows[0])
  subscriptions.stream(stream)
  update({ conversationId, subscribe: true }, windows[1])
  windows[1].webContents.emit('render-process-gone')
  subscriptions.stream(stream)
  assert.deepEqual(
    sent.map((list) => list.length),
    [3, 1]
  )
})

test('reply schemas are reused per action and mutation replies exclude collections', () => {
  assert.equal(
    conversationReplySchema({ action: 'list' }),
    conversationReplySchema({ action: 'list' })
  )
  assert.notEqual(
    conversationReplySchema({ action: 'list' }),
    conversationReplySchema({ action: 'read' })
  )
  assert.notEqual(projectReplySchema({ action: 'state' }), ideaReplySchema({ action: 'state' }))
  assert.equal(
    projectReplySchema({ action: 'delete' }).safeParse({ ok: true, projects: [], workItems: [] })
      .success,
    false
  )
  assert.equal(
    ideaReplySchema({ action: 'edit' }).safeParse({ ok: true, ideas: [] }).success,
    false
  )
})
