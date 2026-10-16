import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeTabId,
  focusTab,
  moveTab,
  workspaceGroups,
  closeTab,
  emptyWorkspace,
  openTab,
  restoreWorkspace,
  selectAdjacentTab,
  type TabContent
} from '../src/renderer/src/models/workspaceTabs.ts'

const project: TabContent = { kind: 'project', entityId: 'p' }
const item: TabContent = { kind: 'workItem', entityId: 'w' }

function threeTabs(): ReturnType<typeof openTab> {
  return openTab(
    openTab(openTab(emptyWorkspace, project, true, 'p'), item, true, 'w'),
    { kind: 'inbox' },
    true,
    'i'
  )
}

test('temporary navigation replaces its slot while permanent tabs keep their entity and state', () => {
  let session = openTab(emptyWorkspace, project, true, 'p')
  session.tabs[0].values = { scrollTop: 20 }
  session = openTab(session, item, false, 'w')
  session = openTab(session, { kind: 'inbox' }, false, 'i')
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
  let session = openTab(emptyWorkspace, item, false, 'w')
  session.tabs[0].values = { draft: 'keep me' }
  session = openTab(session, project, true, 'p')
  session = openTab(session, item, true, 'unused')
  assert.equal(session.tabs.length, 2)
  assert.equal(activeTabId(session), 'w')
  assert.equal(session.tabs[0].temporary, false)
  assert.deepEqual(session.tabs[0].values, { draft: 'keep me' })
  session = openTab(session, item, false, 'unused')
  assert.equal(session.tabs[0].temporary, false)
})

test('closing uses the right neighbor, then left, and permits an empty workspace', () => {
  let session = openTab(
    openTab(openTab(emptyWorkspace, project, true, 'p'), item, true, 'w'),
    { kind: 'inbox' },
    true,
    'i'
  )
  session = closeTab(focusTab(session, 'w'), 'w')
  assert.equal(activeTabId(session), 'i')
  session = closeTab(session, 'i')
  assert.equal(activeTabId(session), 'p')
  assert.deepEqual(closeTab(session, 'p'), emptyWorkspace)
})

test('Alt navigation wraps and closing an inactive tab preserves the active tab', () => {
  const session = openTab(openTab(emptyWorkspace, project, true, 'p'), item, true, 'w')
  assert.equal(activeTabId(selectAdjacentTab(session, 1)), 'p')
  assert.equal(activeTabId(selectAdjacentTab(focusTab(session, 'p'), -1)), 'w')
  assert.equal(activeTabId(closeTab(session, 'p')), 'w')
  assert.deepEqual(selectAdjacentTab(emptyWorkspace, 1), emptyWorkspace)
})

test('restoration keeps drafts, order and selection, repairs duplicates and rejects malformed tabs', () => {
  const session = openTab(openTab(emptyWorkspace, project, true, 'p'), item, false, 'w')
  session.tabs[1].values = { draft: 'unsaved', scrollTop: 100 }
  assert.deepEqual(restoreWorkspace(JSON.parse(JSON.stringify(session))), session)
  const repaired = restoreWorkspace({
    tabs: [
      ...session.tabs,
      session.tabs[1],
      { id: 'i', content: { kind: 'inbox' }, temporary: true },
      { id: 'broken', content: { kind: 'project' } }
    ],
    activeId: 'missing'
  })
  assert.equal(repaired.tabs.length, 3)
  assert.equal(repaired.tabs.filter(({ temporary }) => temporary).length, 1)
  assert.equal(activeTabId(repaired), 'p')
  assert.deepEqual(restoreWorkspace(null), emptyWorkspace)
})

test('new conversations are unique per project and persisted conversations have one tab', () => {
  const content: TabContent = { kind: 'conversation', entityId: null, projectId: 'p' }
  const session = openTab(
    openTab(emptyWorkspace, content, true, 'new'),
    content,
    false,
    'duplicate'
  )
  assert.equal(session.tabs.length, 1)
  assert.equal(activeTabId(session), 'new')
})

test('restoration keeps separate views of one conversation and their independent drafts', () => {
  const content: TabContent = { kind: 'conversation', entityId: 'c', projectId: 'p' }
  const session = openTab(emptyWorkspace, content, true, 'original')
  session.tabs.push({ ...session.tabs[0], id: 'second', values: { draft: 'second draft' } })
  assert.deepEqual(restoreWorkspace(JSON.parse(JSON.stringify(session))), session)
})

test('main-view navigation promotes its source and retains drafts while opening a preview', () => {
  let session = openTab(emptyWorkspace, project, false, 'p')
  session.tabs[0].values = { draft: 'retain me' }
  session = openTab(session, item, false, 'w', 'p')
  assert.deepEqual(
    session.tabs.map(({ id, temporary }) => ({ id, temporary })),
    [
      { id: 'p', temporary: false },
      { id: 'w', temporary: true }
    ]
  )
  assert.deepEqual(session.tabs[0].values, { draft: 'retain me' })
  session = openTab(session, project, false, 'unused', 'w')
  assert.equal(session.tabs.length, 2)
  assert.equal(activeTabId(session), 'p')
  assert.ok(session.tabs.every(({ temporary }) => !temporary))
})

test('reordering tabs preserves their drafts and promotes a moved preview', () => {
  let session = threeTabs()
  session.tabs[1].values = { draft: 'keep', scrollTop: 120 }
  session.tabs[1].temporary = true
  session = moveTab(session, 'w', 'main', 'p')
  assert.deepEqual(
    session.tabs.map(({ id }) => id),
    ['w', 'p', 'i']
  )
  assert.deepEqual(session.tabs[0].values, { draft: 'keep', scrollTop: 120 })
  assert.equal(session.tabs[0].temporary, false)
  session = moveTab(session, 'w', 'main')
  assert.deepEqual(
    session.tabs.map(({ id }) => id),
    ['p', 'i', 'w']
  )
  assert.equal(activeTabId(session), 'w')
  assert.equal(moveTab(session, 'w', 'missing'), session)
  assert.equal(
    openTab(session, { kind: 'project', entityId: 'other' }, true, 'other', undefined, 'missing'),
    session
  )
  assert.equal(moveTab(session, 'w', 'main', 'w'), session)
})

test('splits start equally, keep independent selections and collapse when a group empties', () => {
  let session = moveTab(threeTabs(), 'w', 'main', undefined, 'right', 'right')
  assert.equal(session.layout.kind, 'split')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  assert.equal(session.layout.ratio, 0.5)
  assert.equal(session.layout.direction, 'horizontal')
  assert.deepEqual(
    workspaceGroups(session.layout).map(({ id, activeId }) => [id, activeId]),
    [
      ['main', 'i'],
      ['right', 'w']
    ]
  )
  session = focusTab(session, 'p')
  assert.equal(workspaceGroups(session.layout)[1].activeId, 'w')
  assert.equal(activeTabId(selectAdjacentTab(session, 1)), 'i')
  session = moveTab(session, 'i', 'right', 'w')
  assert.deepEqual(
    session.tabs.filter(({ groupId }) => groupId === 'right').map(({ id }) => id),
    ['i', 'w']
  )
  session = moveTab(session, 'p', 'right')
  assert.equal(session.layout.kind, 'group')
  assert.equal(workspaceGroups(session.layout)[0].id, 'right')
  assert.deepEqual(closeTab(closeTab(closeTab(session, 'p'), 'w'), 'i'), emptyWorkspace)
})

test('nested splits and resized ratios round-trip; closing a split preserves the sibling layout', () => {
  let session = moveTab(threeTabs(), 'w', 'main', undefined, 'left', 'left')
  session = moveTab(session, 'i', 'main', undefined, 'bottom', 'bottom')
  if (session.layout.kind !== 'split') throw new Error('Expected split')
  session.layout.ratio = 0.35
  assert.deepEqual(restoreWorkspace(JSON.parse(JSON.stringify(session))), session)
  assert.equal(workspaceGroups(session.layout).length, 3)
  session = closeTab(session, 'w')
  assert.equal(session.layout.kind, 'split')
  if (session.layout.kind !== 'split') throw new Error('Expected remaining split')
  assert.equal(session.layout.direction, 'vertical')
  assert.equal(activeTabId(session), 'i')
})

test('a sole tab cannot split onto itself, but can move to an edge of another group', () => {
  const single = openTab(emptyWorkspace, project, true, 'p')
  assert.equal(moveTab(single, 'p', 'main', undefined, 'right'), single)
  const split = moveTab(threeTabs(), 'w', 'main', undefined, 'right', 'right')
  const moved = moveTab(split, 'w', 'main', undefined, 'top', 'top')
  assert.deepEqual(
    workspaceGroups(moved.layout).map(({ id }) => id),
    ['top', 'main']
  )
})

test('moving the selected tab leaves its right neighbor selected in the source group', () => {
  const session = moveTab(focusTab(threeTabs(), 'w'), 'w', 'main', undefined, 'right', 'right')
  assert.equal(workspaceGroups(session.layout)[0].activeId, 'i')
  const selected = moveTab(session, 'i', 'right')
  assert.equal(workspaceGroups(selected.layout)[0].activeId, 'p')
})

test('legacy sessions migrate without losing selection, previews or drafts; corrupt layouts recover tabs', () => {
  const tabs = threeTabs().tabs.map(({ id, content, temporary, values }) => ({
    id,
    content,
    temporary,
    values
  }))
  tabs[1].temporary = true
  tabs[1].values = { draft: 'legacy draft' }
  const migrated = restoreWorkspace({ tabs, activeId: 'w' })
  assert.equal(activeTabId(migrated), 'w')
  assert.deepEqual(migrated.tabs[1].values, tabs[1].values)
  assert.equal(migrated.tabs[1].temporary, true)
  const recovered = restoreWorkspace({
    tabs,
    layout: { kind: 'split', id: 'broken', first: null },
    activeId: 'w'
  })
  assert.deepEqual(recovered, migrated)
})

test('project editor tabs are distinct from Kanban, deduplicated and restored with drafts', () => {
  const content: TabContent = { kind: 'projectEditor', entityId: 'p' }
  let session = openTab(emptyWorkspace, project, false, 'board')
  session = openTab(session, content, false, 'editor', 'board')
  session.tabs[1].values = { 'project-draft': { name: 'Unsaved project' } }
  session.tabs[0].values = { 'collapsed-columns': ['planning'] }
  session = openTab(session, content, true, 'duplicate')
  assert.equal(session.tabs.length, 2)
  assert.equal(session.tabs[0].temporary, false)
  assert.equal(activeTabId(session), 'editor')
  assert.deepEqual(restoreWorkspace(JSON.parse(JSON.stringify(session))), session)
})
