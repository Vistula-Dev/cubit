import { strict as assert } from 'node:assert'
import test from 'node:test'
import { WorkItem } from '../src/renderer/src/models/WorkItem.ts'

test('edits content and changes lifecycle and ordering independently', () => {
  const item = WorkItem.create('project', 'Draft', 'Initial description', false, 'draft', 0)
  const { id, projectId } = item

  item.edit('Ready', 'Updated description', true)
  item.setLifecycleState('implementing')
  item.setOrdering(2)

  assert.equal(item.id, id)
  assert.equal(item.projectId, projectId)
  assert.equal(item.name, 'Ready')
  assert.equal(item.description, 'Updated description')
  assert.equal(item.assistanceMode, true)
  assert.equal(item.lifecycleState, 'implementing')
  assert.equal(item.ordering, 2)
})

test('only changes assistance mode while in draft', () => {
  const item = WorkItem.create('project', 'Draft', '', true, 'planning', 0)

  item.edit('Planned', 'Updated description', false)

  assert.equal(item.name, 'Planned')
  assert.equal(item.description, 'Updated description')
  assert.equal(item.assistanceMode, true)
})
