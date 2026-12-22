import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AgentRunSlot } from '../../src/main/AgentRunSlot.ts'

test('Agent Runs share one application slot until it closes', () => {
  const slot = new AgentRunSlot()
  const runId = crypto.randomUUID()
  slot.claim(runId)
  assert.throws(() => slot.claim(crypto.randomUUID()), /already active/)
  slot.release(crypto.randomUUID())
  assert.equal(slot.active, true)
  slot.release(runId)
  assert.equal(slot.active, false)
  slot.close()
  assert.throws(() => slot.claim(crypto.randomUUID()), /already active/)
})
