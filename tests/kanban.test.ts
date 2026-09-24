import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  canMoveWorkItemToColumn,
  getDropTarget,
  getKanbanItemOrder,
  getKanbanColumn,
  getKanbanMoveEntry,
  moveKanbanItem,
  moveKanbanItemOver,
  recordKanbanMove
} from '../src/renderer/src/models/kanban.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'

test('maps manual and assisted lifecycle states to Kanban columns', () => {
  assert.equal(getKanbanColumn('review').id, 'review')
  assert.equal(getKanbanColumn('execution_proposal').id, 'planning')
  assert.equal(getKanbanColumn('preparing_implementation_plan').id, 'planning')
  assert.equal(getKanbanColumn('implementation_plan_ready').id, 'planning')
  assert.equal(getKanbanColumn('execution_proposal_failed').id, 'attention')
  assert.equal(getKanbanColumn('implementation_plan_failed').id, 'attention')
  assert.equal(getKanbanColumn('implementation_pending').id, 'running')
  assert.equal(getKanbanColumn('implementing').id, 'running')
  assert.equal(getKanbanColumn('implementation_complete').id, 'running')
  assert.equal(getKanbanColumn('implementation_paused').id, 'attention')
  assert.equal(getKanbanColumn('implementation_failed').id, 'attention')
  assert.equal(getKanbanColumn('implementation_cancelled').id, 'attention')
  assert.equal(getKanbanMoveEntry('planning')?.type, 'moved_to_planning')
  assert.equal(getKanbanMoveEntry('attention'), undefined)
})

test('targets the bottom of a column when hovering its drop zone', () => {
  const first = WorkItem.create('project', 'First', '', false, 0)
  const second = WorkItem.create('project', 'Second', '', false, 1)
  const target = getDropTarget([first, second], first.id, 'backlog')

  assert.deepEqual(target, { columnId: 'backlog', index: 2 })
  assert.deepEqual(moveKanbanItem(getKanbanItemOrder([first, second]), first.id, target).backlog, [
    second.id,
    first.id
  ])
})

test('reorders adjacent items and moves items between columns', () => {
  const first = WorkItem.create('project', 'First', '', false, 0)
  const second = WorkItem.create('project', 'Second', '', false, 1)
  const third = WorkItem.create('project', 'Third', '', false, 2)
  const itemOrder = getKanbanItemOrder([first, second, third])

  const reordered = moveKanbanItemOver(itemOrder, first.id, second.id)
  assert.deepEqual(reordered.backlog, [second.id, first.id, third.id])

  const reorderedUp = moveKanbanItemOver(itemOrder, second.id, first.id)
  assert.deepEqual(reorderedUp.backlog, [second.id, first.id, third.id])

  const moved = moveKanbanItem(reordered, first.id, { columnId: 'planning', index: 0 })
  assert.deepEqual(moved.backlog, [second.id, third.id])
  assert.deepEqual(moved.planning, [first.id])

  assert.deepEqual(getDropTarget([first, second, third], first.id, first.id, moved), {
    columnId: 'planning',
    index: 0
  })
})

test('records manual column changes and restricts assisted moves to reordering', () => {
  const manual = WorkItem.create('project', 'Manual', '', false, 0)
  const assisted = WorkItem.create('project', 'Assisted', '', true, 1)

  assert.equal(recordKanbanMove(manual, 'planning'), true)
  assert.equal(manual.lifecycleState, 'planning')
  assert.equal(manual.timeline.at(-1)?.type, 'moved_to_planning')

  const timelineLength = manual.timeline.length
  assert.equal(recordKanbanMove(manual, 'planning'), true)
  assert.equal(manual.timeline.length, timelineLength)

  assert.equal(canMoveWorkItemToColumn(assisted, 'backlog'), true)
  assert.equal(recordKanbanMove(assisted, 'backlog'), true)
  assert.equal(assisted.timeline.length, 1)
  assert.equal(canMoveWorkItemToColumn(assisted, 'planning'), false)
  assert.equal(recordKanbanMove(assisted, 'planning'), false)
  assert.equal(assisted.lifecycleState, 'draft')
  assert.equal(assisted.timeline.length, 1)
  assert.equal(recordKanbanMove(manual, 'attention'), false)
})
