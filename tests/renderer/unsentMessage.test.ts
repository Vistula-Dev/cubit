import assert from 'node:assert/strict'
import test from 'node:test'
import {
  holdsMessage,
  needsKeeping,
  showInOpenTab
} from '../../src/renderer/src/components/workbench/unsentMessage.ts'
import {
  activeTabId,
  emptyWorkbench,
  openTab,
  type WorkbenchSession,
  type WorkbenchTab
} from '../../src/renderer/src/models/workbenchTabs.ts'

const content = { kind: 'conversation', entityId: 'c', projectId: 'p' } as const

function tab(id: string, values: WorkbenchTab['values']): WorkbenchTab {
  return { id, groupId: 'main', content, temporary: false, values }
}

test('text, a context chip or a file counts as an unsent message, and empty markup does not', () => {
  assert.ok(holdsMessage({ 'message-html': '<p>Hello</p>' }))
  assert.ok(holdsMessage({ 'message-html': '<p><span data-context-chip="{}"></span></p>' }))
  assert.ok(holdsMessage({ 'message-attachments': ['file'] }))
  assert.ok(!holdsMessage({ 'message-html': '<p></p>', 'message-attachments': [] }))
  assert.ok(!holdsMessage({ scrollTop: 10 }))
})

test('a closing copy is stored only if no view that stays open holds the same message', () => {
  const message = { 'message-html': '<p>Hello</p>', 'message-attachments': ['file'] }
  const first = tab('a', { ...message, scrollTop: 1 })
  const tabs = [first, tab('b', message), tab('c', { ...message, 'message-html': '<p>Other</p>' })]
  assert.ok(!needsKeeping(first, tabs, new Set(['a'])))
  assert.ok(needsKeeping(first, tabs, new Set(['a', 'b'])))
  assert.ok(needsKeeping(tabs[2], tabs, new Set(['c'])))
  assert.ok(!needsKeeping(tab('d', { scrollTop: 1 }), tabs, new Set(['d'])))
  const draft = { ...first, content: { ...content, entityId: null } }
  assert.ok(needsKeeping(draft, [draft, { ...draft, id: 'e' }], new Set(['a'])))
})

test('a kept message replaces the empty view of its Conversation in place', () => {
  const opened = openTab(emptyWorkbench, content, 'empty', { permanent: true })
  const session: WorkbenchSession = { ...opened, selectedIds: ['empty'] }
  const view = { values: { 'message-html': '<p>Hello</p>' } }
  const shown = showInOpenTab(session, 'empty', 'new', view)
  // The new ID mounts the editor again, which reads its text only then.
  assert.equal(activeTabId(shown), 'new')
  assert.deepEqual(shown.selectedIds, ['new'])
  assert.deepEqual(shown.tabs[0].values, view.values)
})
