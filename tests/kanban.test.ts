import { strict as assert } from 'node:assert'
import test from 'node:test'
import { canTransitionWorkItem, getKanbanColumn } from '../src/renderer/src/models/kanban.ts'

test('maps lifecycle state to a column and currently permits transitions', () => {
  assert.equal(getKanbanColumn('awaiting_publication_approval').id, 'review')
  assert.equal(canTransitionWorkItem('draft', 'completed'), true)
})
