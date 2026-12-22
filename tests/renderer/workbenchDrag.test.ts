import assert from 'node:assert/strict'
import test from 'node:test'
import {
  readWorkbenchDrag,
  dropWorkbenchTab,
  startWorkbenchDrag,
  workbenchDragType
} from '../../src/renderer/src/models/workbenchDrag.ts'
import {
  closeTab,
  activeTabId,
  emptyWorkbench,
  openTab,
  restoreWorkbench,
  workbenchGroups
} from '../../src/renderer/src/models/workbenchTabs.ts'

function transfer(data = ''): DataTransfer {
  return {
    getData: () => data,
    setData: (type: string, value: string) => {
      assert.equal(type, workbenchDragType)
      data = value
    },
    effectAllowed: 'none'
  } as unknown as DataTransfer
}

test('internal tabs allow copy or move while sidebar drags copy a view', () => {
  const data = transfer()
  startWorkbenchDrag(data, { tabId: 'tab' })
  assert.equal(data.effectAllowed, 'copyMove')
  assert.deepEqual(readWorkbenchDrag(data), { tabId: 'tab' })
  const content = { kind: 'conversation' as const, entityId: 'c', projectId: 'p' }
  startWorkbenchDrag(data, { content })
  assert.equal(data.effectAllowed, 'copy')
  assert.deepEqual(readWorkbenchDrag(data), { content })
})

test('sidebar drops copy the conversation at the insertion position without replacing its draft', () => {
  const content = { kind: 'conversation' as const, entityId: 'c', projectId: 'p' }
  const original = openTab(emptyWorkbench, content, 'original', { permanent: true })
  original.tabs[0].values = { draft: 'keep me' }
  const copied = dropWorkbenchTab(
    original,
    { content },
    { groupId: 'main', beforeId: 'original' },
    'copy'
  )
  assert.deepEqual(
    copied.tabs.map(({ id }) => id),
    ['copy', 'original']
  )
  assert.deepEqual(copied.tabs[0].values, {})
  assert.equal(copied.tabs[1], original.tabs[0])
  assert.deepEqual(restoreWorkbench(JSON.parse(JSON.stringify(copied))), copied)
  assert.deepEqual(closeTab(copied, 'copy'), original)
})

test('copying a sole tab creates an equal split; ordinary dragging still moves', () => {
  const content = { kind: 'conversation' as const, entityId: 'c', projectId: 'p' }
  const original = openTab(emptyWorkbench, content, 'original', { permanent: true })
  const copied = dropWorkbenchTab(
    original,
    { tabId: 'original' },
    { groupId: 'main', side: 'right', copy: true },
    'copy',
    'right'
  )
  assert.equal(copied.tabs.length, 2)
  assert.equal(copied.layout.kind, 'split')
  if (copied.layout.kind !== 'split') throw new Error('Expected split')
  assert.equal(copied.layout.ratio, 0.5)
  assert.deepEqual(
    workbenchGroups(copied.layout).map(({ activeId }) => activeId),
    ['original', 'copy']
  )
  const moved = dropWorkbenchTab(copied, { tabId: 'copy' }, { groupId: 'main' })
  assert.equal(moved.tabs.length, 2)
  assert.equal(moved.layout.kind, 'group')
  assert.equal(dropWorkbenchTab(original, { tabId: 'missing' }, { groupId: 'main' }), original)
  assert.equal(dropWorkbenchTab(original, { content }, { groupId: 'missing' }), original)
  const first = dropWorkbenchTab(
    emptyWorkbench,
    { content },
    { groupId: 'main', side: 'right' },
    'first'
  )
  assert.equal(activeTabId(first), 'first')
  assert.equal(first.layout.kind, 'group')
})

test('invalid or unrelated drag payloads are ignored', () => {
  for (const data of [
    '',
    'not json',
    'null',
    '{"tabId":3}',
    '{"content":{"kind":"project"}}',
    '{"content":{"kind":"conversation","entityId":"c"}}',
    '{"content":{"kind":"unknown"}}'
  ])
    assert.equal(readWorkbenchDrag(transfer(data)), null)
})
