import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { AgentRunSlot, type RunWork } from '../../src/main/AgentRunSlot.ts'
import { userMessage } from '../../src/main/UserFacingError.ts'

const projects = new Map([['payments', 'Payments']])
const workItems = new Map([['refund', 'Refund export']])
const names = {
  project: (id: string) => projects.get(id),
  workItem: (id: string) => workItems.get(id)
}
const refund: RunWork = {
  activity: 'implementing',
  waiting: false,
  projectId: 'payments',
  workItemId: 'refund',
  ideaId: null,
  conversationId: 'conversation',
  providerId: 'codex',
  sessionId: null
}

function refusal(slot: AgentRunSlot): string {
  try {
    slot.claim(randomUUID())
  } catch (error) {
    return userMessage(error, 'Unexpected failure.')
  }
  throw new Error('The claim was not refused.')
}

test('Run claims share capacity, release independently, and close safely', () => {
  const slot = new AgentRunSlot(() => 2)
  slot.claim('one')
  slot.claim('two')
  assert.equal(slot.active, true)
  assert.throws(() => slot.claim('three'), /2 Runs are working/)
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
  slot.claim('one')
  slot.claim('two')
  slot.claim('three')
  limit = 1
  assert.throws(() => slot.claim('four'), /3 Runs are working/)
  slot.release('one')
  slot.release('two')
  assert.equal(slot.active, true)
  assert.throws(() => slot.claim('four'), /1 Run is working/)
  slot.release('three')
  slot.claim('four')
})

test('the limit names the Project, activity, Work Item and start of the working Run', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T10:00:00Z') })
  const slot = new AgentRunSlot(() => 1, names)
  slot.claim('one')
  slot.describe('one', () => refund)
  t.mock.timers.tick(12 * 60_000)
  assert.equal(
    refusal(slot),
    '1 Run is working. Payments is implementing “Refund export”. Started 12 minutes ago.'
  )
})

test('one of two starts gets the last place, and the other hears that a Run is starting', () => {
  const slot = new AgentRunSlot(() => 1, names)
  slot.claim('one')
  assert.equal(refusal(slot), '1 Run is working. Another Run is starting.')
  assert.deepEqual(
    slot.activeWork().map(({ id }) => id),
    ['one']
  )
})

test('the limit names every Run, however long the message becomes', () => {
  const slot = new AgentRunSlot(() => 16, names)
  for (let run = 0; run < 16; run++) {
    slot.claim(String(run))
    slot.describe(String(run), () => refund)
  }
  assert.equal(refusal(slot).match(/Refund export/g)?.length, 16)
})

test('active work follows a place from its claim to its release and announces each change', () => {
  let changes = 0
  const slot = new AgentRunSlot(
    () => 1,
    names,
    () => changes++
  )
  let waiting = false
  slot.claim('one')
  slot.describe('one', () => ({ ...refund, waiting }))
  waiting = true
  const [work] = slot.activeWork()
  assert.deepEqual(work, {
    ...refund,
    waiting: true,
    id: 'one',
    usesRunPlace: true,
    startedAt: work.startedAt
  })
  slot.release('one')
  assert.equal(changes, 3)
  slot.describe('one', () => refund)
  assert.deepEqual(slot.activeWork(), [])
})
