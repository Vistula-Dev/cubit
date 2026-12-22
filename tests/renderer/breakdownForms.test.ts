import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { BreakdownContent, TicketProposal } from '../../src/shared/ideas/ideaDelivery.ts'
import { mergeTickets } from '../../src/renderer/src/components/ideas/breakdownForms.ts'

function ticket(id: string, blockers: string[] = []): TicketProposal {
  return {
    id,
    title: id,
    objective: `Deliver ${id}`,
    exclusions: `Exclude ${id}`,
    acceptanceCriteria: [`Check ${id}`],
    requirementIds: [`requirement-${id}`],
    decisionIds: [`decision-${id}`],
    blockers: blockers.map((ticketId) => ({ ticketId, kind: 'code' }))
  }
}
test('merging proposals keeps the target identity and scope while redirecting downstream code blockers', () => {
  const content: BreakdownContent = {
    tickets: [ticket('first'), ticket('second', ['first']), ticket('third', ['first', 'second'])],
    deferrals: []
  }
  const result = mergeTickets(content, 'first', 'second')
  assert.deepEqual(
    result.tickets.map(({ id }) => id),
    ['second', 'third']
  )
  assert.deepEqual(result.tickets[0].acceptanceCriteria, ['Check second', 'Check first'])
  assert.deepEqual(result.tickets[0].requirementIds, ['requirement-second', 'requirement-first'])
  assert.deepEqual(result.tickets[0].decisionIds, ['decision-second', 'decision-first'])
  assert.deepEqual(result.tickets[0].blockers, [])
  assert.deepEqual(result.tickets[1].blockers, [{ ticketId: 'second', kind: 'code' }])
  assert.match(result.tickets[0].exclusions, /Exclude first/)
  assert.equal(content.tickets.length, 3)
})
