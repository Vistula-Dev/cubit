import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDelimitedTable } from '../../src/renderer/src/components/conversations/parseDelimitedTable.ts'

test('parses quoted CSV cells and line breaks', () => {
  assert.deepEqual(parseDelimitedTable('name,note\r\n"Ada, Jr.","said ""hello""\nagain"', ','), [
    ['name', 'note'],
    ['Ada, Jr.', 'said "hello"\nagain']
  ])
  assert.deepEqual(parseDelimitedTable('one\ttwo\n3\t4', '\t'), [
    ['one', 'two'],
    ['3', '4']
  ])
})
