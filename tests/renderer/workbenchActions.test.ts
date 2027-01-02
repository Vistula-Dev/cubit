import assert from 'node:assert/strict'
import test from 'node:test'
import {
  emptyWorkbench,
  openTab,
  restoreWorkbench,
  workbenchGroups,
  activeTabId
} from '../../src/renderer/src/models/workbenchTabs.ts'
import {
  applyPreset,
  adjacentGroup,
  moveGroup,
  closeCandidates,
  closeWorkbenchTabs,
  pinTab,
  reopenTab,
  returnTabs,
  selectTab,
  toggleGroupLock
} from '../../src/renderer/src/components/workbench/workbenchActions.ts'
import { dropWorkbenchTab } from '../../src/renderer/src/models/workbenchDrag.ts'

function session(): ReturnType<typeof openTab> {
  return openTab(
    openTab(
      openTab(emptyWorkbench, { kind: 'project', entityId: 'p' }, 'p', { permanent: true }),
      { kind: 'workItem', entityId: 'w' },
      'w',
      { permanent: true }
    ),
    { kind: 'inbox' },
    'i',
    { permanent: true }
  )
}

test('returned tabs join the session without undoing later changes', () => {
  const [project, workItem, inbox] = session().tabs
  const left = closeWorkbenchTabs(session(), ['p', 'w', 'i'])
  const later = openTab(left, { kind: 'ideas', entityId: 'all' }, 'later', { permanent: true })
  const returned = returnTabs(later, [
    { ...project, values: { draft: 'retain' } },
    { ...workItem, groupId: 'gone' }
  ])
  assert.deepEqual(
    returned.tabs.map(({ id, groupId }) => [id, groupId]),
    [
      ['later', later.activeGroupId],
      ['p', project.groupId],
      ['w', later.activeGroupId]
    ]
  )
  assert.equal(returned.tabs[1].values.draft, 'retain')
  assert.equal(activeTabId(returned), 'later')
  assert.equal(activeTabId(returnTabs(left, [inbox])), 'i')
})

test('opening a preview leaves a preview that is in transfer', () => {
  const preview = openTab(emptyWorkbench, { kind: 'project', entityId: 'a' }, 'a')
  const opened = openTab(preview, { kind: 'project', entityId: 'b' }, 'b', { keep: new Set(['a']) })
  assert.deepEqual(
    opened.tabs.map(({ id, temporary }) => [id, temporary]),
    [
      ['a', true],
      ['b', true]
    ]
  )
})

test('bulk close excludes pinned tabs, respects group boundaries and reopens a separate view', () => {
  let current = pinTab(session(), 'p')
  current.tabs[1].values = { draft: 'retain' }
  assert.deepEqual(
    closeCandidates(current, 'w', 'others').map(({ id }) => id),
    ['i']
  )
  assert.deepEqual(
    closeCandidates(current, 'w', 'right').map(({ id }) => id),
    ['i']
  )
  current = closeWorkbenchTabs(current, ['w'])
  current = reopenTab(current)
  assert.deepEqual(current.tabs.find(({ id }) => id === 'w')?.values, { draft: 'retain' })
  current = dropWorkbenchTab(
    current,
    { tabId: 'w' },
    { groupId: 'main', side: 'right', copy: true },
    'copy',
    'right'
  )
  assert.deepEqual(
    closeCandidates(current, 'copy', 'group').map(({ id }) => id),
    ['copy']
  )
  current = reopenTab(closeWorkbenchTabs(current, ['copy']))
  assert.equal(current.tabs.filter(({ content }) => content.kind === 'workItem').length, 2)
})

test('grid presets preserve tab identities and drafts, can contain empty groups and round-trip', () => {
  const original = session()
  original.tabs[1].values = { draft: 'never lose' }
  for (const preset of ['single', 'columns', 'rows', 'threeColumns', 'grid'] as const) {
    const next = applyPreset(original, preset)
    assert.deepEqual(
      next.tabs.map(({ id, values }) => ({ id, values })),
      original.tabs.map(({ id, values }) => ({ id, values }))
    )
    assert.equal(
      workbenchGroups(next.layout).length,
      preset === 'grid' ? 4 : preset === 'threeColumns' ? 3 : preset === 'single' ? 1 : 2
    )
    assert.deepEqual(
      restoreWorkbench(JSON.parse(JSON.stringify(next))),
      JSON.parse(JSON.stringify(next))
    )
  }
})

test('locked groups redirect navigation, explicitly dropped tabs may enter them, and previews are per group', () => {
  let current = applyPreset(session(), 'columns')
  const other = workbenchGroups(current.layout)[1].id
  current = toggleGroupLock(current, 'main')
  current = openTab(current, { kind: 'project', entityId: 'a' }, 'a')
  assert.equal(current.tabs.find(({ id }) => id === 'a')?.groupId, other)
  current = toggleGroupLock(current, 'main')
  current = openTab({ ...current, activeGroupId: 'main' }, { kind: 'project', entityId: 'b' }, 'b')
  assert.equal(current.tabs.filter(({ temporary }) => temporary).length, 2)
  assert.equal(restoreWorkbench(current).tabs.filter(({ temporary }) => temporary).length, 2)
  current = toggleGroupLock(toggleGroupLock(current, 'main'), other)
  const opened = openTab(current, { kind: 'project', entityId: 'c' }, 'c', { permanent: true })
  assert.equal(workbenchGroups(opened.layout).length, 3)
  const dropped = dropWorkbenchTab(
    current,
    { content: { kind: 'inbox' } },
    { groupId: 'main' },
    'drop'
  )
  assert.equal(dropped.tabs.find(({ id }) => id === 'drop')?.groupId, 'main')
})

test('merging preset groups promotes moved previews and selects a view in an empty destination', () => {
  let current = applyPreset(emptyWorkbench, 'columns')
  const other = workbenchGroups(current.layout)[1].id
  current = openTab({ ...current, activeGroupId: 'main' }, { kind: 'project', entityId: 'a' }, 'a')
  current = openTab({ ...current, activeGroupId: other }, { kind: 'project', entityId: 'b' }, 'b')
  current.tabs[1].values = { draft: 'retain' }
  const merged = applyPreset(current, 'single')
  assert.equal(merged.tabs.filter(({ temporary }) => temporary).length, 1)
  assert.deepEqual(merged.tabs[1].values, { draft: 'retain' })
  const onlyOther = { ...current, tabs: current.tabs.filter(({ id }) => id === 'b') }
  assert.equal(activeTabId(applyPreset(onlyOther, 'single')), 'b')
})

test('range selection and multi-tab or group drops preserve order, drafts and copy semantics', () => {
  let current = selectTab(session(), 'p', 'single')
  current = selectTab(current, 'w', 'range')
  assert.deepEqual(current.selectedIds, ['p', 'w'])
  current.tabs[1].values = { draft: 'keep' }
  const moved = dropWorkbenchTab(
    current,
    { tabId: 'p', tabIds: ['p', 'w'] },
    { groupId: 'main', side: 'right' },
    'unused',
    'right'
  )
  assert.deepEqual(
    moved.tabs.filter(({ groupId }) => groupId === 'right').map(({ id }) => id),
    ['p', 'w']
  )
  assert.deepEqual(moved.tabs.find(({ id }) => id === 'w')?.values, { draft: 'keep' })
  const merged = dropWorkbenchTab(moved, { groupId: 'right' }, { groupId: 'main' })
  assert.equal(workbenchGroups(merged.layout).length, 1)
  const copy = dropWorkbenchTab(
    merged,
    { groupId: 'main' },
    { groupId: 'main', side: 'bottom', copy: true },
    'unused',
    'bottom'
  )
  assert.equal(copy.tabs.length, 6)
  assert.equal(workbenchGroups(copy.layout).length, 2)
  assert.ok(activeTabId(copy))
})

test('restore validates inner views, pinned previews, locks and maximized groups', () => {
  const current = pinTab(session(), 'w')
  current.tabs[0].innerView = { direction: 'vertical', values: { draft: 'inner draft' } }
  current.maximizedGroupId = 'main'
  assert.deepEqual(restoreWorkbench(current), current)
  const invalid = restoreWorkbench({
    ...current,
    maximizedGroupId: 'missing',
    tabs: [{ ...current.tabs[0], temporary: true, innerView: { direction: 'broken', values: [] } }]
  })
  assert.equal(invalid.tabs[0].temporary, false)
  assert.equal(invalid.tabs[0].innerView, undefined)
  assert.equal(invalid.maximizedGroupId, undefined)
})

test('directional group navigation follows the spatial grid rather than tab order', () => {
  const current = applyPreset(session(), 'grid')
  const groups = workbenchGroups(current.layout)
  assert.equal(adjacentGroup(current, 'right'), groups[1].id)
  assert.equal(adjacentGroup(current, 'bottom'), groups[2].id)
  assert.equal(adjacentGroup(current, 'left'), undefined)
  assert.equal(adjacentGroup({ ...current, activeGroupId: groups[3].id }, 'top'), groups[1].id)
})

test('supporting tabs share opening and closing rules without reopening duplicates', () => {
  const content = { kind: 'supporting' as const, entityId: 'changes' }
  let current = openTab(emptyWorkbench, content, 'changes', { permanent: true })
  current = openTab(current, content, 'duplicate', { permanent: true })
  assert.equal(current.tabs.length, 1)
  assert.equal(activeTabId(current), 'changes')
  current = closeWorkbenchTabs(current, ['changes'])
  assert.equal(current.tabs.length, 0)
  current = openTab(current, content, 'new-changes', { permanent: true })
  current = reopenTab(current)
  assert.equal(current.tabs.length, 1)
  assert.equal(activeTabId(current), 'new-changes')
  assert.equal(current.closedTabs?.length, 0)
  assert.equal(restoreWorkbench(current).tabs[0].content.kind, 'supporting')
})

test('moving a group right carries its ordered tabs and active editor', () => {
  const original = applyPreset(selectTab(session(), 'w', 'single'), 'columns')
  const moved = moveGroup(original, 'right')
  const [, right] = workbenchGroups(moved.layout)
  assert.equal(right.id, moved.activeGroupId)
  assert.deepEqual(
    moved.tabs.filter((tab) => tab.groupId === right.id).map((tab) => tab.id),
    ['p', 'w', 'i']
  )
  assert.equal(activeTabId(moved), 'w')
  assert.equal(moveGroup(moved, 'right'), moved)
})

test('a full-height group has no neighbor below it across a vertical divider', () => {
  const columns = applyPreset(session(), 'columns')
  const { layout } = columns
  assert.equal(layout.kind, 'split')
  const rows = applyPreset(session(), 'rows').layout
  assert.equal(rows.kind, 'split')
  const current = { ...columns, layout: { ...layout, second: { ...rows, first: layout.second } } }
  assert.equal(moveGroup(current, 'bottom'), current)
})
