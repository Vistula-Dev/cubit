import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  canTransitionWorkItem,
  getDropTarget,
  getKanbanColumn,
  getProjectedColumnWorkItems
} from '../src/renderer/src/models/kanban.ts'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'

test('maps lifecycle state to a column and currently permits transitions', () => {
  assert.equal(getKanbanColumn('awaiting_publication_approval').id, 'review')
  assert.equal(canTransitionWorkItem('draft', 'completed'), true)
})

test('projects a dragged item at the bottom of its column', () => {
  const first = WorkItem.create(1, 'First', '', false, 'draft', 0)
  const second = WorkItem.create(1, 'Second', '', false, 'draft', 1)
  const target = getDropTarget([first, second], first.id, 'backlog')

  assert.deepEqual(target, { columnId: 'backlog', index: 1 })
  assert.deepEqual(
    getProjectedColumnWorkItems([first, second], 'backlog', first.id, target).map(
      ({ name }) => name
    ),
    ['Second', 'First']
  )
})
