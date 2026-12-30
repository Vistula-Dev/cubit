import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkbenchSessionStore } from '../../src/renderer/src/components/workbench/WorkbenchSessionStore.ts'
import { emptyWorkbench, openTab } from '../../src/renderer/src/models/workbenchTabs.ts'
import { dropWorkbenchTab } from '../../src/renderer/src/models/workbenchDrag.ts'

test('draft edits persist current text without notifying React; structural edits preserve the latest drafts', () => {
  const store = new WorkbenchSessionStore()
  store.setSession(
    openTab(emptyWorkbench, { kind: 'conversation', entityId: 'c', projectId: 'p' }, 'tab', {
      permanent: true
    })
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
    dropWorkbenchTab(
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
  const restored = new WorkbenchSessionStore()
  restored.setSession(JSON.parse(JSON.stringify(store.getSession())))
  assert.equal(restored.getDraft('tab', false), 'Latest draft')
  unsubscribe()
  stopWriting()
})

test('restoring the saved workspace keeps tabs opened before it loaded', () => {
  const store = new WorkbenchSessionStore()
  store.setSession((session) =>
    openTab(session, { kind: 'ideas', entityId: 'all' }, 'early', { permanent: true })
  )
  const saved = openTab(
    emptyWorkbench,
    { kind: 'conversation', entityId: 'c', projectId: 'p' },
    'saved',
    { permanent: true }
  )
  store.restore(saved)
  assert.deepEqual(
    store.getSnapshot().tabs.map(({ id }) => id),
    ['saved', 'early']
  )
  store.setSession(saved)
  store.restore(emptyWorkbench)
  assert.equal(store.getSession().tabs.length, 0)
})

test('quiet values survive restoration and subsequent structural changes', () => {
  const store = new WorkbenchSessionStore()
  store.setSession((session) =>
    openTab(session, { kind: 'ideas', entityId: 'all' }, 'early', { permanent: true })
  )
  let renders = 0
  let values = 0
  store.subscribe(() => renders++)
  store.subscribeValues(() => values++)
  const snapshot = store.getSnapshot()
  store.setValue('early', false, 'scrollTop', 42)
  assert.equal(store.getSnapshot(), snapshot)
  assert.equal(renders, 0)
  assert.equal(values, 1)
  store.restore(emptyWorkbench)
  assert.equal(store.getValue('early', false, 'scrollTop'), 42)
  store.setSession((session) => ({ ...session, innerFocusedId: 'early' }))
  assert.equal(store.getValue('early', false, 'scrollTop'), 42)
})

test('queued values flush before structural close and before the current session is read', () => {
  const store = new WorkbenchSessionStore()
  store.setSession((session) =>
    openTab(session, { kind: 'ideas', entityId: 'all' }, 'tab', { permanent: true })
  )
  store.queueValue('tab', false, 'scrollTop', 12)
  store.queueValue('tab', false, 'scrollTop', 24)
  assert.equal(store.getValue('tab', false, 'scrollTop'), undefined)
  assert.equal(store.getLatestValue('tab', false, 'scrollTop'), 24)
  assert.equal(store.getSession().tabs[0].values.scrollTop, 24)
  store.queueValue('tab', false, 'scrollTop', 48)
  store.setSession((session) => ({ ...session, closedTabs: session.tabs, tabs: [] }))
  assert.equal(store.getSession().closedTabs?.[0].values.scrollTop, 48)
})

test('queued drafts defer HTML serialization until flushed and cancel when cleared', () => {
  const store = new WorkbenchSessionStore()
  store.setSession((session) =>
    openTab(session, { kind: 'conversation', entityId: 'c', projectId: 'p' }, 'tab', {
      permanent: true
    })
  )
  let reads = 0
  let html = '<p>Keep this draft</p>'
  store.queueDraft('tab', false, () => {
    reads++
    return html
  })
  assert.equal(reads, 0)
  html = '<p>Updated draft</p>'
  assert.equal(store.getSession().tabs[0].values['message-html'], '<p>Updated draft</p>')
  assert.equal(reads, 1)
  store.queueDraft('tab', false, () => {
    reads++
    return '<p>Stale draft</p>'
  })
  store.setDraft('tab', false, '')
  store.flushValues()
  assert.equal(reads, 1)
  assert.equal(store.getDraft('tab', false), '')
})

test('panel changes are saved without redrawing editors and survive restoration', () => {
  const store = new WorkbenchSessionStore()
  let renders = 0
  const writes: boolean[] = []
  store.subscribe(() => renders++)
  store.onChange((structural) => writes.push(structural))
  store.setWindowState((state) => ({
    ...state,
    panels: { ...state.panels, navigation: { open: false, size: 300 } }
  }))
  assert.equal(renders, 0)
  assert.deepEqual(writes, [false])
  store.restore({
    ...emptyWorkbench,
    windowState: { ...store.getWindowState(), selectedShells: { p: 'pwsh' } }
  })
  assert.deepEqual(store.getWindowState().panels.navigation, { open: false, size: 300 })
  assert.deepEqual(store.getSession().windowState?.selectedShells, { p: 'pwsh' })
})
