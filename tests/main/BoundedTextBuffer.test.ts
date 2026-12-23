import assert from 'node:assert/strict'
import test from 'node:test'
import { BoundedTextBuffer } from '../../src/main/BoundedTextBuffer.ts'

test('BoundedTextBuffer matches tail-slice semantics across arbitrary chunk sizes', () => {
  const limit = 16
  const buffer = new BoundedTextBuffer(limit)
  let expected = ''
  const chunks = ['', 'abc', 'defgh', 'ijkl', 'mnopqr', 's', 'tuvwxyz', '0123456789abcdefghij', 'Z']

  for (const chunk of chunks) {
    buffer.append(chunk)
    expected = (expected + chunk).slice(-limit)
    assert.equal(buffer.length, expected.length)
    assert.equal(buffer.isEmpty, expected.length === 0)
    assert.equal(buffer.toString(), expected)
  }

  buffer.clear()
  assert.equal(buffer.length, 0)
  assert.equal(buffer.isEmpty, true)
  assert.equal(buffer.toString(), '')
})

test('BoundedTextBuffer trims a single large front chunk incrementally without losing alignment', () => {
  const buffer = new BoundedTextBuffer(10)
  buffer.append('0123456789')
  for (let i = 0; i < 15; i++) buffer.append(String(i % 10))
  assert.equal(buffer.length, 10)
  assert.equal(buffer.toString(), '5678901234')
})

test('BoundedTextBuffer handles high-volume chunked writes past 1 MB cap', () => {
  const limit = 1_000_000
  const buffer = new BoundedTextBuffer(limit)
  const chunk = 'a'.repeat(50)
  for (let i = 0; i < 30_000; i++) buffer.append(chunk)
  buffer.append('TAIL_MARKER')
  const result = buffer.toString()
  assert.equal(result.length, limit)
  assert.ok(result.endsWith('TAIL_MARKER'))
  assert.equal(result.slice(0, -'TAIL_MARKER'.length), 'a'.repeat(limit - 'TAIL_MARKER'.length))
})
