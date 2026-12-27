import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AgentRunSlot } from '../../src/main/AgentRunSlot.ts'

test('Run claims share capacity, release independently, and close safely', () => {
  const slot = new AgentRunSlot(() => 2)
  slot.claim('one')
  slot.claim('two')
  assert.equal(slot.active, true)
  assert.throws(() => slot.claim('three'), /limit has been reached/)
  assert.throws(() => slot.claim('one'), /already active/)
  slot.release('unknown')
  slot.release('one')
  slot.release('one')
  assert.equal(slot.active, true)
  slot.claim('three')
  slot.close()
  slot.release('two')
  slot.release('three')
  assert.equal(slot.active, false)
  assert.throws(() => slot.claim('four'), /closing/)
})

test('lowering the limit preserves active Runs and blocks claims until below capacity', () => {
  let limit = 3
  const slot = new AgentRunSlot(() => limit)
  for (const id of ['one', 'two', 'three']) slot.claim(id)
  limit = 1
  assert.throws(() => slot.claim('four'), /limit has been reached/)
  slot.release('one')
  slot.release('two')
  assert.equal(slot.active, true)
  assert.throws(() => slot.claim('four'), /limit has been reached/)
  slot.release('three')
  slot.claim('four')
  assert.equal(slot.active, true)
})
