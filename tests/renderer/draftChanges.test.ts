import type { IdeaCriterion } from '../../src/shared/ideas/ideaEvidence.ts'
import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { BreakdownContent, TicketProposal } from '../../src/shared/ideas/ideaDelivery.ts'
import type {
  Idea,
  SpecificationContent,
  SpecificationRevision
} from '../../src/shared/ideas/ideas.ts'
import { breakdownChanges } from '../../src/renderer/src/components/ideas/breakdownForms.ts'
import { specificationChanges } from '../../src/renderer/src/components/ideas/ideaForms.ts'

function criterion(number: number, text: string): IdeaCriterion {
  return { id: `criterion-${number}`, number, text, sources: [] }
}

const content: SpecificationContent = {
  problem: 'Slow sign-in',
  intendedBehavior: 'Fast sign-in',
  constraints: '',
  nonGoals: '',
  decisionIds: [],
  sources: [],
  requirements: [
    {
      id: 'one',
      number: 1,
      text: 'Use passkeys',
      acceptanceCriteria: [criterion(1, 'Works offline')],
      sources: [],
      decisionIds: [],
      questionIds: []
    },
    {
      id: 'two',
      number: 2,
      text: 'Keep passwords',
      acceptanceCriteria: [criterion(2, 'Still accepted')],
      sources: [],
      decisionIds: [],
      questionIds: []
    }
  ]
}
const idea = { findings: [], questions: [] } as unknown as Idea
const revision = { content, questions: [], decisions: [] } as unknown as SpecificationRevision

function ticket(id: string, fields: Partial<TicketProposal> = {}): TicketProposal {
  return {
    id,
    title: `Ticket ${id}`,
    objective: 'Deliver it',
    exclusions: '',
    acceptanceCriteria: ['Done'],
    requirementIds: ['one'],
    decisionIds: [],
    blockers: [],
    ...fields
  }
}

test('a specification draft names its changed, added and removed parts', () => {
  assert.deepEqual(specificationChanges(content, idea, revision), [])
  const edited: SpecificationContent = {
    ...content,
    problem: 'Unsafe sign-in',
    requirements: [
      {
        ...content.requirements[1],
        acceptanceCriteria: [criterion(2, 'Still accepted'), criterion(3, 'Rate limited')]
      },
      {
        id: 'three',
        number: 3,
        text: 'Log attempts',
        acceptanceCriteria: [criterion(4, 'Logged')],
        sources: [],
        decisionIds: [],
        questionIds: []
      }
    ]
  }
  assert.deepEqual(specificationChanges(edited, idea, revision), [
    { label: 'Problem', text: { saved: 'Slow sign-in', edited: 'Unsafe sign-in' } },
    {
      label: 'Requirement R-002',
      text: {
        saved: 'Keep passwords\n• Still accepted',
        edited: 'Keep passwords\n• Still accepted\n• Rate limited'
      }
    },
    { label: 'Requirement R-003 (added)', text: { saved: '', edited: 'Log attempts\n• Logged' } },
    {
      label: 'Saved requirement R-001 (removed)',
      text: { saved: 'Use passkeys\n• Works offline', edited: '' }
    }
  ])
})

test('a specification draft ignores only the whitespace that saving trims', () => {
  const padded: SpecificationContent = {
    ...content,
    problem: 'Slow sign-in ',
    constraints: ' ',
    requirements: content.requirements.map((item) => ({ ...item, text: `${item.text} ` }))
  }
  assert.deepEqual(
    specificationChanges(padded, idea, revision).map(({ label }) => label),
    ['Constraints']
  )
})

test('a first specification draft lists only the parts it fills', () => {
  assert.deepEqual(
    specificationChanges(content, idea, undefined).map(({ label }) => label),
    ['Problem', 'Intended behavior', 'Requirement R-001 (added)', 'Requirement R-002 (added)']
  )
})

test('a breakdown draft names changes by the saved ticket title', () => {
  const saved: BreakdownContent = { tickets: [ticket('a'), ticket('b')], deferrals: [] }
  assert.deepEqual(breakdownChanges(saved, structuredClone(saved)), [])
  const edited: BreakdownContent = {
    tickets: [ticket('a', { title: 'Renamed', objective: 'Ship it' }), ticket('c', { title: '' })],
    deferrals: [{ requirementId: 'two', kind: 'gap', reason: 'Later' }]
  }
  assert.deepEqual(breakdownChanges(saved, edited), [
    { label: 'Ticket a: Title' },
    { label: 'Ticket a: Objective', text: { saved: 'Deliver it', edited: 'Ship it' } },
    { label: 'New ticket (added)', text: { saved: '', edited: 'Deliver it\n• Done' } },
    { label: 'Ticket b (removed)', text: { saved: 'Deliver it\n• Done', edited: '' } },
    { label: 'Requirement coverage and deferrals' }
  ])
})

test('a specification draft reports changed criterion evidence with its stable requirement number', () => {
  const edited = structuredClone(content)
  edited.requirements[0].acceptanceCriteria[0].sources.push({
    conversationId: 'conversation',
    turnId: 'turn',
    messageId: 'message'
  })
  assert.deepEqual(specificationChanges(edited, idea, revision), [
    { label: 'Requirement R-001 acceptance criteria' }
  ])
})
