import assert from 'node:assert/strict'
import test from 'node:test'
import { parseClickUpLists } from '../../src/renderer/src/integrations/clickup/parseClickUpLists.ts'

test('accepts a copied ClickUp List URL, query strings, and numeric IDs', () => {
  assert.deepEqual(
    parseClickUpLists('https://app.clickup.com/2694726/v/l/li/901223504195?view=board'),
    { ids: ['901223504195'], error: null }
  )
  assert.deepEqual(parseClickUpLists('123, https://app.clickup.com/1/v/l/li/456 123'), {
    ids: ['123', '456'],
    error: null
  })
  assert.deepEqual(parseClickUpLists(''), { ids: [], error: null })
})

test('rejects task links, unrelated sites, malformed values, and too many Lists', () => {
  for (const input of [
    'https://app.clickup.com/t/123',
    'https://example.com/1/v/l/li/123',
    'https://app.clickup.com/1/v/l/li/nope',
    '123, invalid',
    Array.from({ length: 51 }, (_, index) => String(index + 1)).join(',')
  ]) {
    assert.ok(parseClickUpLists(input).error, input)
    assert.deepEqual(parseClickUpLists(input).ids, [])
  }
})
