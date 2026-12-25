import assert from 'node:assert/strict'
import test from 'node:test'
import { EntityStore } from '../../src/renderer/src/components/workbench/entityStore.ts'
import {
  sameConversationRow,
  type ConversationRowProps
} from '../../src/renderer/src/components/sidebar/sameConversationRow.ts'
import type { ConversationSummary } from '../../src/shared/conversations.ts'

test('a Conversation update invalidates its row but keeps another row stable', () => {
  const store = new EntityStore<ConversationSummary>()
  const first = { id: 'first', title: 'First' } as ConversationSummary
  const second = { id: 'second', title: 'Second' } as ConversationSummary
  store.replace([first, second])
  const callbacks = { onOpen: () => {}, onDelete: () => {}, onRename: () => {} }
  const row = (conversation: ConversationSummary): ConversationRowProps => ({
    ...callbacks,
    conversation,
    grouped: false,
    selected: false
  })
  const beforeFirst = row(store.get('first')!)
  const beforeSecond = row(store.get('second')!)
  store.replace([{ ...first, title: 'Updated' }, { ...second }])
  assert.equal(sameConversationRow(beforeFirst, row(store.get('first')!)), false)
  assert.equal(sameConversationRow(beforeSecond, row(store.get('second')!)), true)
  assert.equal(sameConversationRow(beforeSecond, { ...beforeSecond, selected: true }), false)
  assert.equal(sameConversationRow(beforeSecond, { ...beforeSecond, seen: 'new message' }), false)
  assert.equal(sameConversationRow(beforeSecond, { ...beforeSecond, onOpen: () => {} }), false)
})
