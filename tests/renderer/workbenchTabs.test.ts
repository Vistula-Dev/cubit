import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultWindowState } from '../../src/renderer/src/models/windowState.ts'
import {
  activeTabId,
  focusTab,
  moveTab,
  workbenchGroups,
  closeTab,
  emptyWorkbench,
  openTab,
  restoreWorkbench,
  selectAdjacentTab,
  type TabContent
} from '../../src/renderer/src/models/workbenchTabs.ts'

const project: TabContent = { kind: 'project', entityId: 'p' }
const item: TabContent = { kind: 'workItem', entityId: 'w' }

function threeTabs(): ReturnType<typeof openTab> {
  return openTab(
    openTab(openTab(emptyWorkbench, project, 'p', { permanent: true }), item, 'w', {
      permanent: true
    }),
    { kind: 'inbox' },
    'i',
    { permanent: true }
  )
}

test('temporary navigation replaces its slot while permanent tabs keep their entity and state', () => {
  let session = openTab(emptyWorkbench, project, 'p', { permanent: true })
  session.tabs[0].values = { scrollTop: 20 }
  session = openTab(session, item, 'w')
  session = openTab(session, { kind: 'inbox' }, 'i')
  assert.deepEqual(
    session.tabs.map(({ id }) => id),
    ['p', 'i']
  )
  assert.deepEqual(session.tabs[0], {
    id: 'p',
    groupId: 'main',
    content: project,
    temporary: false,
    values: { scrollTop: 20 }
  })
  assert.equal(activeTabId(session), 'i')
})

test('opening an entity focuses its existing tab and Enter promotes without duplicating', () => {
  let session = openTab(emptyWorkbench, item, 'w')
  session.tabs[0].values = { draft: 'keep me' }
  session = openTab(session, project, 'p', { permanent: true })
  session = openTab(session, item, 'unused', { permanent: true })
  assert.equal(session.tabs.length, 2)
  assert.equal(activeTabId(session), 'w')
  assert.equal(session.tabs[0].temporary, false)
  assert.deepEqual(session.tabs[0].values, { draft: 'keep me' })
  session = openTab(session, item, 'unused')
  assert.equal(session.tabs[0].temporary, false)
})

test('closing uses the right neighbor, then left, and permits an empty workspace', () => {
  let session = openTab(
    openTab(openTab(emptyWorkbench, project, 'p', { permanent: true }), item, 'w', {
      permanent: true
    }),
    { kind: 'inbox' },
    'i',
    { permanent: true }
  )
  session = closeTab(focusTab(session, 'w'), 'w')
  assert.equal(activeTabId(session), 'i')
  session = closeTab(session, 'i')
  assert.equal(activeTabId(session), 'p')
  assert.deepEqual(closeTab(session, 'p'), emptyWorkbench)
})

test('Alt navigation wraps and closing an inactive tab preserves the active tab', () => {
  const session = openTab(openTab(emptyWorkbench, project, 'p', { permanent: true }), item, 'w', {
    permanent: true
  })
  assert.equal(activeTabId(selectAdjacentTab(session, 1)), 'p')
  assert.equal(activeTabId(selectAdjacentTab(focusTab(session, 'p'), -1)), 'w')
  assert.equal(activeTabId(closeTab(session, 'p')), 'w')
  assert.deepEqual(selectAdjacentTab(emptyWorkbench, 1), emptyWorkbench)
})

test('restoration keeps drafts, order and selection, repairs duplicates and rejects malformed tabs', () => {
  const session = openTab(openTab(emptyWorkbench, project, 'p', { permanent: true }), item, 'w')
  session.tabs[1].values = { draft: 'unsaved', scrollTop: 100 }
  assert.deepEqual(restoreWorkbench(JSON.parse(JSON.stringify(session))), session)
  const repaired = restoreWorkbench({
    tabs: [
      ...session.tabs,
      session.tabs[1],
      { id: 'i', content: { kind: 'inbox' }, temporary: true },
      { id: 'broken', content: { kind: 'project' } }
    ]
  })
  assert.equal(repaired.tabs.length, 3)
  assert.equal(repaired.tabs.filter(({ temporary }) => temporary).length, 1)
  assert.equal(activeTabId(repaired), 'p')
  assert.deepEqual(restoreWorkbench(null), emptyWorkbench)
})

test('new conversations are unique per project and persisted conversations have one tab', () => {
  const content: TabContent = { kind: 'conversation', entityId: null, projectId: 'p' }
  const session = openTab(
    openTab(emptyWorkbench, content, 'new', { permanent: true }),
    content,
    'duplicate'
  )
  assert.equal(session.tabs.length, 1)
  assert.equal(activeTabId(session), 'new')
})

test('restoration keeps separate views of one conversation and their independent drafts', () => {
  const content: TabContent = { kind: 'conversation', entityId: 'c', projectId: 'p' }
  const session = openTab(emptyWorkbench, content, 'original', { permanent: true })
  session.tabs.push({ ...session.tabs[0], id: 'second', values: { draft: 'second draft' } })
  assert.deepEqual(restoreWorkbench(JSON.parse(JSON.stringify(session))), session)
})

test('main-view navigation promotes its source and retains drafts while opening a preview', () => {
  let session = openTab(emptyWorkbench, project, 'p')
  session.tabs[0].values = { draft: 'retain me' }
  session = openTab(session, item, 'w', { sourceId: 'p' })
  assert.deepEqual(
    session.tabs.map(({ id, temporary }) => ({ id, temporary })),
    [
      { id: 'p', temporary: false },
      { id: 'w', temporary: true }
    ]
  )
  assert.deepEqual(session.tabs[0].values, { draft: 'retain me' })
  session = openTab(session, project, 'unused', { sourceId: 'w' })
  assert.equal(session.tabs.length, 2)
  assert.equal(activeTabId(session), 'p')
  assert.ok(session.tabs.every(({ temporary }) => !temporary))
})

test('reordering tabs preserves their drafts and promotes a moved preview', () => {
  let session = threeTabs()
  session.tabs[1].values = { draft: 'keep', scrollTop: 120 }
  session.tabs[1].temporary = true
  session = moveTab(session, 'w', { groupId: 'main', beforeId: 'p' })
  assert.deepEqual(
    session.tabs.map(({ id }) => id),
    ['w', 'p', 'i']
  )
  assert.deepEqual(session.tabs[0].values, { draft: 'keep', scrollTop: 120 })
  assert.equal(session.tabs[0].temporary, false)
  session = moveTab(session, 'w', { groupId: 'main' })
  assert.deepEqual(
    session.tabs.map(({ id }) => id),
    ['p', 'i', 'w']
  )
  assert.equal(activeTabId(session), 'w')
  assert.equal(moveTab(session, 'w', { groupId: 'missing' }), session)
  assert.equal(moveTab(session, 'w', { groupId: 'main', beforeId: 'w' }), session)
})

test('splits start equally, keep independent selections and collapse when a group empties', () => {
  let session = moveTab(threeTabs(), 'w', { groupId: 'main', side: 'right' }, 'right')
  assert.equal(session.layout.kind, 'split')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  assert.equal(session.layout.ratio, 0.5)
  assert.equal(session.layout.direction, 'horizontal')
  assert.deepEqual(
    workbenchGroups(session.layout).map(({ id, activeId }) => [id, activeId]),
    [
      ['main', 'i'],
      ['right', 'w']
    ]
  )
  session = focusTab(session, 'p')
  assert.equal(workbenchGroups(session.layout)[1].activeId, 'w')
  assert.equal(activeTabId(selectAdjacentTab(session, 1)), 'i')
  session = moveTab(session, 'i', { groupId: 'right', beforeId: 'w' })
  assert.deepEqual(
    session.tabs.filter(({ groupId }) => groupId === 'right').map(({ id }) => id),
    ['i', 'w']
  )
  session = moveTab(session, 'p', { groupId: 'right' })
  assert.equal(session.layout.kind, 'group')
  assert.equal(workbenchGroups(session.layout)[0].id, 'right')
  assert.deepEqual(closeTab(closeTab(closeTab(session, 'p'), 'w'), 'i'), emptyWorkbench)
})

test('nested splits and resized ratios round-trip; closing a split preserves the sibling layout', () => {
  let session = moveTab(threeTabs(), 'w', { groupId: 'main', side: 'left' }, 'left')
  session = moveTab(session, 'i', { groupId: 'main', side: 'bottom' }, 'bottom')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  session.layout.ratio = 0.35
  assert.deepEqual(restoreWorkbench(JSON.parse(JSON.stringify(session))), session)
  assert.equal(workbenchGroups(session.layout).length, 3)
  session = closeTab(session, 'w')
  assert.equal(session.layout.kind, 'split')
  if (session.layout.kind !== 'split') throw new Error('Expected remaining split')
  assert.equal(session.layout.direction, 'vertical')
  assert.equal(activeTabId(session), 'i')
})

test('a sole tab cannot split onto itself, but can move to an edge of another group', () => {
  const single = openTab(emptyWorkbench, project, 'p', { permanent: true })
  assert.equal(moveTab(single, 'p', { groupId: 'main', side: 'right' }), single)
  const split = moveTab(threeTabs(), 'w', { groupId: 'main', side: 'right' }, 'right')
  const moved = moveTab(split, 'w', { groupId: 'main', side: 'top' }, 'top')
  assert.deepEqual(
    workbenchGroups(moved.layout).map(({ id }) => id),
    ['top', 'main']
  )
})

test('moving the selected tab leaves its right neighbor selected in the source group', () => {
  const session = moveTab(
    focusTab(threeTabs(), 'w'),
    'w',
    { groupId: 'main', side: 'right' },
    'right'
  )
  assert.equal(workbenchGroups(session.layout)[0].activeId, 'i')
  const selected = moveTab(session, 'i', { groupId: 'right' })
  assert.equal(workbenchGroups(selected.layout)[0].activeId, 'p')
})

test('corrupt layouts recover every tab with its preview and draft', () => {
  const tabs = threeTabs().tabs.map(({ id, content, temporary, values }) => ({
    id,
    content,
    temporary,
    values
  }))
  tabs[1].temporary = true
  tabs[1].values = { draft: 'unsaved draft' }
  const recovered = restoreWorkbench({
    tabs,
    layout: { kind: 'split', id: 'broken', first: null }
  })
  assert.equal(activeTabId(recovered), tabs[0].id)
  assert.deepEqual(recovered.tabs[1].values, tabs[1].values)
  assert.equal(recovered.tabs[1].temporary, true)
})

test('project editor tabs are distinct from Kanban, deduplicated and restored with drafts', () => {
  const content: TabContent = { kind: 'projectEditor', entityId: 'p' }
  let session = openTab(emptyWorkbench, project, 'board')
  session = openTab(session, content, 'editor', { sourceId: 'board' })
  session.tabs[1].values = { 'project-draft': { name: 'Unsaved project' } }
  session.tabs[0].values = { 'collapsed-columns': ['planning'] }
  session = openTab(session, content, 'duplicate', { permanent: true })
  assert.equal(session.tabs.length, 2)
  assert.equal(session.tabs[0].temporary, false)
  assert.equal(activeTabId(session), 'editor')
  assert.deepEqual(restoreWorkbench(JSON.parse(JSON.stringify(session))), session)
})

test('restoration keeps panels, focus and the active group, and repairs missing targets', () => {
  const session = moveTab(threeTabs(), 'w', { groupId: 'main', side: 'right' }, 'right')
  session.tabs[0].innerView = { direction: 'horizontal', values: {} }
  session.innerFocusedId = session.tabs[0].id
  session.windowState = {
    panels: {
      ...defaultWindowState.panels,
      navigation: { open: false, size: 300 },
      terminalMaximized: true
    },
    selectedShells: { p: 'pwsh' },
    focus: { region: 'support', name: 'Changes', index: 1 }
  }
  const saved = JSON.parse(JSON.stringify(session))
  assert.deepEqual(restoreWorkbench(saved), session)

  const damaged = restoreWorkbench({
    ...saved,
    activeGroupId: 'missing',
    innerFocusedId: 'missing',
    windowState: {
      panels: { navigation: { open: 'no', size: 300 }, support: null },
      selectedShells: 1,
      focus: { region: 'elsewhere', name: 'Changes' }
    }
  })
  assert.equal(damaged.activeGroupId, 'main')
  assert.equal(damaged.innerFocusedId, undefined)
  assert.deepEqual(damaged.windowState, {
    ...defaultWindowState,
    panels: { ...defaultWindowState.panels, navigation: { open: true, size: 300 } },
    focus: undefined
  })
})
