import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkspaceSessionStore } from '../../src/renderer/src/components/workspace/WorkspaceSessionStore.ts'
import { emptyWorkspace, openTab } from '../../src/renderer/src/models/workspaceTabs.ts'
import { dropWorkspaceTab } from '../../src/renderer/src/models/workspaceDrag.ts'

test('draft edits persist current text without notifying React; structural edits preserve the latest drafts', () => {
  const store = new WorkspaceSessionStore()
  store.setSession(
    openTab(emptyWorkspace, { kind: 'conversation', entityId: 'c', projectId: 'p' }, true, 'tab')
  )
  store.setSession((session) => ({
    ...session,
    tabs: session.tabs.map((tab) => ({
      ...tab,
      innerView: { direction: 'horizontal', values: {} }
    }))
  }))
  let renders = 0
  let writes = 0
  let structuralWrites = 0
  const unsubscribe = store.subscribe(() => renders++)
  const stopWriting = store.onChange((structural) => {
    writes++
    if (structural) structuralWrites++
  })
  const rendered = store.getSnapshot()
  for (let count = 1; count <= 100; count++) store.setDraft('tab', false, 'a'.repeat(count))
  for (let count = 99; count >= 0; count--) store.setDraft('tab', false, 'a'.repeat(count))
  store.setDraft('tab', true, 'Inner draft')
  assert.equal(renders, 0)
  assert.equal(writes, 201)
  assert.equal(structuralWrites, 0)
  assert.equal(store.getSnapshot(), rendered)
  assert.equal(store.getDraft('tab', false), '')
  assert.equal(store.getDraft('tab', true), 'Inner draft')
  store.setDraft('tab', false, 'Latest draft')
  store.setSession((session) =>
    dropWorkspaceTab(
      session,
      { tabId: 'tab' },
      { groupId: session.activeGroupId, side: 'right', copy: true }
    )
  )
  assert.equal(renders, 1)
  assert.equal(structuralWrites, 1)
  assert.equal(store.getSnapshot(), store.getSession())
  assert.equal(store.getSession().tabs.length, 2)
  assert.equal(store.getSession().tabs[0].values['message-html'], 'Latest draft')
  assert.equal(store.getSession().tabs[0].innerView?.values['message-html'], 'Inner draft')
  assert.deepEqual(store.getSession().tabs[1].values, {})
  const restored = new WorkspaceSessionStore()
  restored.setSession(JSON.parse(JSON.stringify(store.getSession())))
  assert.equal(restored.getDraft('tab', false), 'Latest draft')
  unsubscribe()
  stopWriting()
})

test('restoring the saved workspace keeps tabs opened before it loaded', () => {
  const store = new WorkspaceSessionStore()
  store.setSession((session) => openTab(session, { kind: 'ideas', entityId: 'all' }, true, 'early'))
  const saved = openTab(
    emptyWorkspace,
    { kind: 'conversation', entityId: 'c', projectId: 'p' },
    true,
    'saved'
  )
  store.restore(saved)
  assert.deepEqual(
    store.getSnapshot().tabs.map(({ id }) => id),
    ['saved', 'early']
  )
  store.setSession(saved)
  store.restore(emptyWorkspace)
  assert.equal(store.getSession().tabs.length, 0)
})
