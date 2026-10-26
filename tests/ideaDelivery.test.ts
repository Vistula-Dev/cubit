import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { breakdownContentSchema, validateBreakdown } from '../src/shared/ideaDelivery.ts'

test('reviewed scope requires covered or explicitly deferred requirements and an acyclic code graph', () => {
  const requirementId = randomUUID()
  const first = randomUUID()
  const second = randomUUID()
  const ticket = (id: string): import('../src/shared/ideaDelivery.ts').TicketProposal => ({
    id,
    title: 'Deliver a slice',
    objective: 'Observable behavior',
    exclusions: '',
    acceptanceCriteria: ['Can verify the behavior'],
    requirementIds: [requirementId],
    decisionIds: [],
    blockers: []
  })
  const content = breakdownContentSchema.parse({
    tickets: [ticket(first), ticket(second)],
    deferrals: []
  })
  assert.deepEqual(validateBreakdown(content, [requirementId], [], false), [])
  content.tickets[1].blockers.push({ ticketId: first, kind: 'code' })
  assert.deepEqual(validateBreakdown(content, [requirementId], [], true), [])
  content.tickets[0].blockers.push({ ticketId: second, kind: 'code' })
  assert.match(validateBreakdown(content, [requirementId], [], true).join(), /cycle/i)
  content.tickets[0].blockers = [{ ticketId: randomUUID(), kind: 'code' }]
  assert.match(validateBreakdown(content, [requirementId], [], true).join(), /unknown blocker/i)
  assert.match(
    validateBreakdown({ tickets: [], deferrals: [] }, [requirementId], [], true).join(),
    /coverage/i
  )
  assert.deepEqual(
    validateBreakdown(
      { tickets: [], deferrals: [{ requirementId, kind: 'deferred', reason: 'Next version' }] },
      [requirementId],
      [],
      true
    ),
    []
  )
  assert.match(
    validateBreakdown(
      { tickets: [], deferrals: [{ requirementId, kind: 'gap', reason: 'Undecided' }] },
      [requirementId],
      [],
      true
    ).join(),
    /gap/i
  )
})
