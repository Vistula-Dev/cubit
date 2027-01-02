import assert from 'node:assert/strict'
import { test } from 'node:test'
import { specificationChecks } from '../../src/shared/ideas/specificationChecks.ts'
import type { SpecificationDraft } from '../../src/shared/ideas/specificationDraft.ts'

const ids = {
  first: '11111111-1111-4111-8111-111111111111',
  third: '33333333-3333-4333-8333-333333333333',
  firstCriterion: '11111111-1111-4111-9111-111111111111',
  thirdCriterion: '33333333-3333-4333-9333-333333333333',
  decision: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  question: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  conversation: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  turn: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  message: 'ffffffff-ffff-4fff-8fff-ffffffffffff'
}
const source = { conversationId: ids.conversation, turnId: ids.turn, messageId: ids.message }
const idea = {
  conversationIds: [ids.conversation],
  findings: [{ id: ids.decision, text: 'Use JSON', sources: [], status: 'adopted' as const }],
  questions: [{ id: ids.question, text: 'Retention?', blocking: true, answer: null }]
}
const discussion = [
  {
    id: ids.conversation,
    turns: [{ id: ids.turn, status: 'completed', messages: [{ id: ids.message }] }]
  }
]

function draft(change: (draft: SpecificationDraft) => void = () => {}): SpecificationDraft {
  const requirement = (
    id: string,
    number: number,
    criterionId: string
  ): SpecificationDraft['requirements'][number] => ({
    id,
    number,
    text: `Rule ${number}`,
    acceptanceCriteria: [{ id: criterionId, number, text: 'Verify it', sources: [] }],
    sources: [source],
    decisionIds: [ids.decision],
    questionIds: [ids.question]
  })
  const value: SpecificationDraft = {
    problem: 'Problem',
    intendedBehavior: 'Behavior',
    constraints: '',
    nonGoals: '',
    decisionIds: [ids.decision],
    sources: [],
    requirements: [
      requirement(ids.first, 1, ids.firstCriterion),
      requirement(ids.third, 3, ids.thirdCriterion)
    ]
  }
  change(value)
  return value
}

test('complete text with working references has nothing to report', () => {
  assert.deepEqual(specificationChecks(draft(), idea, discussion), [])
})

test('unfinished text names every missing field at its record', () => {
  const unfinished = draft((value) => {
    value.intendedBehavior = ' '
    value.requirements[0].text = ''
    value.requirements[1].acceptanceCriteria = []
  })
  assert.deepEqual(specificationChecks(unfinished, idea, discussion), [
    { level: 'blocker', field: 'intendedBehavior', message: 'Intended behavior is missing' },
    { level: 'blocker', field: ids.first, message: 'Requirement R-001 is missing' },
    {
      level: 'blocker',
      field: `${ids.third}:criteria`,
      message: 'R-003 · Acceptance criterion is missing'
    }
  ])
})

test('requirements and criteria may not share an identity or a number', () => {
  const sameNumbers = draft((value) => {
    value.requirements[1].number = 1
    value.requirements[1].acceptanceCriteria[0].number = 1
  })
  assert.deepEqual(specificationChecks(sameNumbers, idea, discussion), [
    { level: 'blocker', field: ids.third, message: 'Requirement R-001 exists more than once' },
    {
      level: 'blocker',
      field: ids.thirdCriterion,
      message: 'R-001 · Criterion AC-001 exists more than once'
    }
  ])
  const sameIds = draft((value) => {
    value.requirements[1].id = ids.first
    value.requirements[1].acceptanceCriteria[0].id = ids.firstCriterion
  })
  assert.deepEqual(
    specificationChecks(sameIds, idea, discussion).map(({ message }) => message),
    ['Requirement R-003 exists more than once', 'R-003 · Criterion AC-003 exists more than once']
  )
})

test('links to withdrawn decisions and unknown questions are broken', () => {
  const withdrawn = {
    ...idea,
    findings: [{ ...idea.findings[0], status: 'rejected' as const }],
    questions: []
  }
  const content = draft((value) => value.requirements.splice(0, 1))
  assert.deepEqual(specificationChecks(content, withdrawn, discussion), [
    {
      level: 'blocker',
      field: ids.third,
      message: 'R-003 links to a decision that is no longer adopted. Saving removes the link'
    },
    {
      level: 'blocker',
      field: ids.third,
      message: 'R-003 links to a question that no longer exists. Saving removes the link'
    }
  ])
})

test('evidence must be a completed message of the Idea', () => {
  const messages = (
    conversations: typeof discussion,
    conversationIds = idea.conversationIds
  ): string[] =>
    specificationChecks(
      draft((value) => {
        value.requirements.splice(0, 1)
        value.requirements[0].acceptanceCriteria[0].sources = [source]
        value.sources = [source]
      }),
      { ...idea, conversationIds },
      conversations
    ).map(({ level, field, message }) => `${level} ${field} ${message}`)
  const broken = [
    `blocker ${ids.third} R-003 cites a message that is no longer available`,
    `blocker ${ids.thirdCriterion} R-003 · Criterion AC-003 cites a message that is no longer available`,
    'blocker sources Evidence cites a message that is no longer available'
  ]
  const [conversation] = discussion
  assert.deepEqual(messages([{ ...conversation, turns: [] }]), broken)
  assert.deepEqual(
    messages([{ ...conversation, turns: [{ ...conversation.turns[0], status: 'failed' }] }]),
    broken
  )
  assert.deepEqual(messages([], []), broken)
  // A discussion that is still loading says nothing about its messages.
  assert.deepEqual(messages([]), [])
})

test('a requirement without evidence is only a warning, and not before it has text', () => {
  const content = draft((value) => {
    value.requirements[0].sources = []
    value.requirements[0].acceptanceCriteria[0].sources = [source]
    value.requirements[1].sources = []
  })
  assert.deepEqual(specificationChecks(content, idea, discussion), [
    { level: 'warning', field: ids.third, message: 'R-003 has no evidence' }
  ])
  content.requirements[1].text = ''
  assert.deepEqual(
    specificationChecks(content, idea, discussion).map(({ level }) => level),
    ['blocker']
  )
})
