import assert from 'node:assert/strict'
import test from 'node:test'
import {
  closeTab,
  emptyWorkspace,
  openTab,
  restoreWorkspace,
  selectAdjacentTab,
  type TabContent
} from '../src/renderer/src/models/workspaceTabs.ts'

const project: TabContent = { kind: 'project', entityId: 'p' }
const item: TabContent = { kind: 'workItem', entityId: 'w' }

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
    content: project,
    temporary: false,
    values: { scrollTop: 20 }
  })
  assert.equal(session.activeId, 'i')
})

test('opening an entity focuses its existing tab and Enter promotes without duplicating', () => {
  let session = openTab(emptyWorkspace, item, false, 'w')
  session.tabs[0].values = { draft: 'keep me' }
  session = openTab(session, project, true, 'p')
  session = openTab(session, item, true, 'unused')
  assert.equal(session.tabs.length, 2)
  assert.equal(session.activeId, 'w')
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
  session = closeTab({ ...session, activeId: 'w' }, 'w')
  assert.equal(session.activeId, 'i')
  session = closeTab(session, 'i')
  assert.equal(session.activeId, 'p')
  assert.deepEqual(closeTab(session, 'p'), emptyWorkspace)
})

test('Alt navigation wraps and closing an inactive tab preserves the active tab', () => {
  const session = openTab(openTab(emptyWorkspace, project, true, 'p'), item, true, 'w')
  assert.equal(selectAdjacentTab(session, 1).activeId, 'p')
  assert.equal(selectAdjacentTab({ ...session, activeId: 'p' }, -1).activeId, 'w')
  assert.equal(closeTab(session, 'p').activeId, 'w')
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
  assert.equal(repaired.activeId, 'p')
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
  assert.equal(session.activeId, 'new')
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
  assert.equal(session.activeId, 'p')
  assert.ok(session.tabs.every(({ temporary }) => !temporary))
})
