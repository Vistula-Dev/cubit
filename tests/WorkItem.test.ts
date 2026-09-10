import { strict as assert } from 'node:assert'
import test from 'node:test'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'

test('edits content and changes lifecycle and ordering independently', () => {
  const item = WorkItem.create(1, 'Draft', 'Initial description', false, 'backlog', 0)
  const { id, projectId } = item

  item.edit('Ready', 'Updated description', true)
  item.setLifecycleState('in-progress')
  item.setOrdering(2)

  assert.equal(item.id, id)
  assert.equal(item.projectId, projectId)
  assert.equal(item.name, 'Ready')
  assert.equal(item.description, 'Updated description')
  assert.equal(item.assistanceMode, true)
  assert.equal(item.lifecycleState, 'in-progress')
  assert.equal(item.ordering, 2)
})
