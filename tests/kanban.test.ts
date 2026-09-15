import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  canTransitionWorkItem,
  getDropTarget,
  getKanbanItemOrder,
  getKanbanColumn,
  moveKanbanItem
} from '../src/renderer/src/models/kanban.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'

test('maps lifecycle state to a column and enforces workflow transitions', () => {
  assert.equal(getKanbanColumn('awaiting_publication_approval').id, 'review')
  assert.equal(canTransitionWorkItem('draft', 'planning'), true)
  assert.equal(canTransitionWorkItem('draft', 'completed'), false)
  assert.equal(canTransitionWorkItem('draft', 'failed'), false)
  assert.equal(canTransitionWorkItem('failed', 'planning'), true)
  assert.equal(canTransitionWorkItem('completed', 'completed'), true)
})

test('targets the bottom of a column when hovering its drop zone', () => {
  const first = WorkItem.create('project', 'First', '', false, 'draft', 0)
  const second = WorkItem.create('project', 'Second', '', false, 'draft', 1)
  const target = getDropTarget([first, second], first.id, 'backlog')

  assert.deepEqual(target, { columnId: 'backlog', index: 2 })
  assert.deepEqual(moveKanbanItem(getKanbanItemOrder([first, second]), first.id, target).backlog, [
    second.id,
    first.id
  ])
})

test('reorders adjacent items and moves items between columns', () => {
  const first = WorkItem.create('project', 'First', '', false, 'draft', 0)
  const second = WorkItem.create('project', 'Second', '', false, 'draft', 1)
  const third = WorkItem.create('project', 'Third', '', false, 'draft', 2)
  const itemOrder = getKanbanItemOrder([first, second, third])

  const reordered = moveKanbanItem(itemOrder, first.id, { columnId: 'backlog', index: 2 })
  assert.deepEqual(reordered.backlog, [second.id, first.id, third.id])

  const moved = moveKanbanItem(reordered, first.id, { columnId: 'planning', index: 0 })
  assert.deepEqual(moved.backlog, [second.id, third.id])
  assert.deepEqual(moved.planning, [first.id])

  assert.deepEqual(getDropTarget([first, second, third], first.id, first.id, moved), {
    columnId: 'planning',
    index: 0
  })
})
