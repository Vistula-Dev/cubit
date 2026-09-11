import { strict as assert } from 'node:assert'
import test from 'node:test'
import { Project } from '../src/renderer/src/models/Project.ts'

test('edits a project color with its content', () => {
  const project = new Project(1, 'First', 'Initial description', '#1d4ed8')

  project.edit('Renamed', 'Updated description', '#15803d')

  assert.equal(project.name, 'Renamed')
  assert.equal(project.description, 'Updated description')
  assert.equal(project.color, '#15803d')
})
