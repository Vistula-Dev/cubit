import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { IdeaRequirement } from '../../src/shared/ideas/ideaEvidence.ts'
import type { BreakdownRevision } from '../../src/shared/ideas/ideaDelivery.ts'
import {
  requirementEvidence,
  requirementWork
} from '../../src/renderer/src/components/ideas/requirementLinks.ts'

const source = (): IdeaRequirement['sources'][number] => ({
  conversationId: randomUUID(),
  turnId: randomUUID(),
  messageId: randomUUID()
})
const requirement = (
  sources: IdeaRequirement['sources'],
  criteria: IdeaRequirement['sources'][]
): IdeaRequirement => ({
  id: randomUUID(),
  number: 14,
  text: 'Keep logs for 30 days',
  acceptanceCriteria: criteria.map((sources, index) => ({
    id: randomUUID(),
    number: index + 1,
    text: 'Old logs are deleted',
    sources
  })),
  sources,
  decisionIds: [],
  questionIds: []
})
const ticket = (requirementId: string): BreakdownRevision['content']['tickets'][number] => ({
  id: randomUUID(),
  title: 'Delete old logs',
  objective: 'Old logs are gone',
  exclusions: '',
  acceptanceCriteria: ['Old logs are deleted'],
  requirementIds: [requirementId],
  decisionIds: [],
  blockers: []
})
const breakdown = (
  tickets: BreakdownRevision['content']['tickets'],
  batch?: BreakdownRevision['batch']
): Pick<BreakdownRevision, 'content' | 'batch'> => ({
  content: { tickets, deferrals: [] },
  batch
})

test('evidence lists each source once, with the criteria that cite it', () => {
  const [shared, own] = [source(), source()]
  assert.deepEqual(requirementEvidence(requirement([shared], [[shared, own], [own]])), [
    { source: shared, criteria: [1] },
    { source: own, criteria: [1, 2] }
  ])
  assert.deepEqual(requirementEvidence(requirement([], [[]])), [])
})

test('a ticket is listed until its Work Item exists', () => {
  const [created, waiting, other] = [ticket('r14'), ticket('r14'), ticket('r15')]
  const item = { id: 'w1', executionInput: { ideaId: 'idea', ticket: created } }
  const idea = {
    id: 'idea',
    breakdowns: [breakdown([created, waiting, other], [{ ticketId: created.id, workItemId: 'w1' }])]
  }
  assert.deepEqual(requirementWork('r14', idea, [item]), {
    tickets: [waiting],
    workItems: [item]
  })
  // A deleted Work Item leaves only its ticket.
  assert.deepEqual(requirementWork('r14', idea, []).tickets, [created, waiting])
})

test('only the latest breakdown counts, but Work Items of earlier ones stay linked', () => {
  const [old, next] = [ticket('r14'), ticket('r15')]
  const item = { id: 'w1', executionInput: { ideaId: 'idea', ticket: old } }
  const elsewhere = { id: 'w2', executionInput: { ideaId: 'another idea', ticket: old } }
  const idea = { id: 'idea', breakdowns: [breakdown([old]), breakdown([next])] }
  assert.deepEqual(requirementWork('r14', idea, [item, elsewhere, { id: 'w3' }]), {
    tickets: [],
    workItems: [item]
  })
})
