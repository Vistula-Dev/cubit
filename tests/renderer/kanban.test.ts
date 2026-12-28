import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  canMoveWorkItemToColumn,
  conversationPurposeColor,
  getDropTarget,
  getKanbanItemOrder,
  getKanbanColumn,
  kanbanColumns,
  moveKanbanItem,
  moveKanbanItemOver
} from '../../src/renderer/src/models/kanban.ts'
import { workItem } from '../support/workItem.ts'

test('maps manual and assisted lifecycle states to Kanban columns', () => {
  assert.equal(getKanbanColumn('completed').id, 'done')
  assert.equal(getKanbanColumn('planning').id, 'planning')
  assert.equal(getKanbanColumn('implementing').id, 'running')
  assert.equal(getKanbanColumn('review').id, 'review')
  assert.deepEqual(
    kanbanColumns.map(({ id }) => id),
    ['backlog', 'planning', 'running', 'review', 'done']
  )
})

test('uses Kanban colors for Conversation purposes', () => {
  assert.equal(conversationPurposeColor('planning'), getKanbanColumn('planning').color)
  assert.equal(conversationPurposeColor('implementation'), getKanbanColumn('implementing').color)
  assert.equal(conversationPurposeColor('review'), getKanbanColumn('review').color)
  assert.equal(conversationPurposeColor('general'), 'var(--color-foreground)')
})

test('targets the bottom of a column when hovering its drop zone', () => {
  const first = workItem({ name: 'First', ordering: 0 })
  const second = workItem({ name: 'Second', ordering: 1 })
  const target = getDropTarget([first, second], first.id, 'backlog')

  assert.deepEqual(target, { columnId: 'backlog', index: 2 })
  assert.deepEqual(moveKanbanItem(getKanbanItemOrder([first, second]), first.id, target).backlog, [
    second.id,
    first.id
  ])
})

test('reorders adjacent items and moves items between columns', () => {
  const first = workItem({ name: 'First', ordering: 0 })
  const second = workItem({ name: 'Second', ordering: 1 })
  const third = workItem({ name: 'Third', ordering: 2 })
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

test('manual Work Items move anywhere while assisted ones only reorder in their column', () => {
  const manual = workItem()
  const assisted = workItem({ assistanceMode: true })

  assert.equal(canMoveWorkItemToColumn(manual, 'backlog'), true)
  assert.equal(canMoveWorkItemToColumn(manual, 'done'), true)
  assert.equal(canMoveWorkItemToColumn(assisted, 'backlog'), true)
  assert.equal(canMoveWorkItemToColumn(assisted, 'planning'), false)
})
