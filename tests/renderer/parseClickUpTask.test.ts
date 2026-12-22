import assert from 'node:assert/strict'
import test from 'node:test'
import { parseClickUpTask } from '../../src/renderer/src/integrations/clickup/parseClickUpTask.ts'

test('accepts ClickUp task IDs and task URLs with query strings', () => {
  assert.equal(parseClickUpTask(' incoming1 '), 'incoming1')
  assert.equal(parseClickUpTask('https://app.clickup.com/t/incoming1?view=task'), 'incoming1')
  assert.equal(parseClickUpTask('https://app.clickup.com/t/incoming1/'), 'incoming1')
})

test('rejects unrelated links, non-task links, empty and invalid IDs', () => {
  for (const value of [
    '',
    'https://example.com/t/incoming1',
    'https://app.clickup.com/1/v/l/li/123',
    'http://app.clickup.com/t/incoming1',
    'invalid ID',
    'a'.repeat(201)
  ]) {
    assert.equal(parseClickUpTask(value), null, value)
  }
})
