import assert from 'node:assert/strict'
import test from 'node:test'
import type { IdeaRequirement } from '../../src/shared/ideas/ideaEvidence.ts'
import {
  specificationChangeList,
  type SpecificationSnapshot
} from '../../src/shared/ideas/specificationChangeList.ts'

const source = (messageId: string): IdeaRequirement['sources'][number] => ({
  conversationId: 'c',
  turnId: 't',
  messageId
})

function requirement(number: number, change: Partial<IdeaRequirement> = {}): IdeaRequirement {
  return {
    id: `r${number}`,
    number,
    text: `Requirement ${number}`,
    acceptanceCriteria: [
      { id: `r${number}-a`, number: number * 10, text: 'First', sources: [] },
      { id: `r${number}-b`, number: number * 10 + 1, text: 'Second', sources: [] }
    ],
    sources: [],
    decisionIds: [],
    questionIds: [],
    ...change
  }
}

function specification(
  requirements: IdeaRequirement[],
  change: Partial<SpecificationSnapshot> = {}
): SpecificationSnapshot {
  return {
    content: {
      problem: 'Problem',
      intendedBehavior: 'Behavior',
      requirements,
      constraints: '',
      nonGoals: '',
      decisionIds: [],
      sources: []
    },
    questions: [],
    decisions: [],
    ...change
  }
}

/** One line for each change: what happened, to which record, in which field. */
function summary(before: SpecificationSnapshot, after: SpecificationSnapshot): string[] {
  return specificationChangeList(before, after).map(
    ({ kind, record, field }) => `${kind} ${record.id} ${field}`
  )
}

test('equal Specifications give an empty list', () => {
  const value = specification([requirement(1, { sources: [source('m')] })], {
    questions: [{ id: 'q', text: 'Where?', blocking: true, answer: null }],
    decisions: [{ id: 'd', text: 'JSON', sources: [source('m')] }]
  })
  assert.deepEqual(specificationChangeList(value, structuredClone(value)), [])
})

test('a move and a criterion edit are one moved and one edited', () => {
  const edited = requirement(14)
  edited.acceptanceCriteria[1] = { ...edited.acceptanceCriteria[1], text: 'Second, stricter' }
  const changes = specificationChangeList(
    specification([1, 2, 3, 4, 14].map((number) => requirement(number))),
    specification([requirement(4), requirement(1), requirement(2), requirement(3), edited])
  )
  assert.deepEqual(changes, [
    {
      kind: 'moved',
      record: { type: 'requirement', id: 'r4', number: 4 },
      field: 'position',
      before: 4,
      after: 1
    },
    {
      kind: 'edited',
      record: { type: 'criterion', id: 'r14-b', number: 141 },
      field: 'text',
      before: 'Second',
      after: 'Second, stricter'
    }
  ])
})

test('adding or removing a record moves no other record', () => {
  const [one, two, three] = [1, 2, 3].map((number) => requirement(number))
  const shorter = requirement(2, { acceptanceCriteria: two.acceptanceCriteria.slice(1) })
  assert.deepEqual(summary(specification([one, two]), specification([three, shorter])), [
    'added r3 record',
    'removed r2-a record',
    'removed r1 record'
  ])
})

test('a requirement moved past its neighbor is the one that moved', () => {
  const [one, two, three, four] = [1, 2, 3, 4].map((number) => requirement(number))
  const before = specification([one, two, three, four])
  assert.deepEqual(summary(before, specification([one, two, four, three])), ['moved r4 position'])
  assert.deepEqual(summary(before, specification([two, one, three, four])), ['moved r2 position'])
})

test('a requirement that moved and changed is listed as both', () => {
  assert.deepEqual(
    summary(
      specification([requirement(1), requirement(2), requirement(3)]),
      specification([requirement(3, { text: 'New' }), requirement(1), requirement(2)])
    ),
    ['moved r3 position', 'edited r3 text']
  )
})

test('sections, evidence and links are compared by value', () => {
  const before = specification([
    requirement(1, { sources: [source('a'), source('b')], decisionIds: ['d'] })
  ])
  const after = specification([
    requirement(1, { sources: [source('b'), source('c')], questionIds: ['q'] })
  ])
  after.content.problem = 'Other problem'
  after.content.constraints = 'New constraint'
  after.content.sources = [source('a')]
  before.decisions = after.decisions = [{ id: 'd', text: 'JSON', sources: [] }]
  assert.deepEqual(summary(before, after), [
    'edited problem text',
    'added r1 evidence',
    'removed r1 evidence',
    'removed r1 decision',
    'added r1 question',
    'added constraints text',
    'added sources evidence'
  ])
  const reordered = structuredClone(before)
  reordered.content.requirements[0].sources.reverse()
  assert.deepEqual(summary(before, reordered), [])
})

test('withdrawn and edited decisions are listed without repeating their links', () => {
  const decisions = [
    { id: 'd1', text: 'JSON', sources: [] },
    { id: 'd2', text: 'Local', sources: [] }
  ]
  assert.deepEqual(
    summary(
      specification([requirement(1, { decisionIds: ['d1', 'd2'] })], { decisions }),
      specification([requirement(1, { decisionIds: ['d2'] })], {
        decisions: [{ ...decisions[1], text: 'Local only' }]
      })
    ),
    ['edited d2 text', 'removed d1 record']
  )
})

test('a reopened question that became blocking lists both changes', () => {
  const question = { id: 'q', text: 'Where?', blocking: false, answer: 'Disk' }
  const changes = specificationChangeList(
    specification([], { questions: [question] }),
    specification([], { questions: [{ ...question, blocking: true, answer: null }] })
  )
  const record = { type: 'question', id: 'q' }
  assert.deepEqual(changes, [
    { kind: 'edited', record, field: 'answer', before: 'Disk', after: null },
    { kind: 'edited', record, field: 'blocking', before: false, after: true }
  ])
})

test('a split names its successors and keeps the criteria that moved', () => {
  const old = requirement(14)
  const [first, second] = old.acceptanceCriteria
  const after = specification(
    [
      requirement(21, { acceptanceCriteria: [first] }),
      requirement(22, { acceptanceCriteria: [{ ...second, text: 'Changed' }] })
    ],
    {
      requirementRelations: [
        { kind: 'split', requirementId: 'r14', successorIds: ['r21', 'r22'] },
        { kind: 'superseded', requirementId: 'retired-earlier', successorIds: ['r21'] }
      ]
    }
  )
  assert.deepEqual(summary(specification([old]), after), [
    'added r21 record',
    'moved r14-a requirement',
    'added r22 record',
    'edited r14-b text',
    'moved r14-b requirement',
    'removed r14 record'
  ])
  assert.deepEqual(specificationChangeList(specification([old]), after).at(-1)?.relation, {
    kind: 'split',
    successors: [
      { id: 'r21', number: 21 },
      { id: 'r22', number: 22 }
    ]
  })
})

test('evidence added to an answer is a change of its question', () => {
  const question = { id: 'q', text: 'Where?', blocking: false, answer: 'Disk' }
  assert.deepEqual(
    summary(
      specification([], { questions: [question] }),
      specification([], { questions: [{ ...question, answerSources: [source('a')] }] })
    ),
    ['added q evidence']
  )
})
