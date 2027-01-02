import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SpecificationRevision } from '../../src/shared/ideas/ideas.ts'
import { activeExclusions, withoutExcludedScope } from '../../src/shared/ideas/scopeExclusions.ts'
import { specificationReadiness } from '../../src/shared/ideas/specificationReadiness.ts'

const q = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  text: 'Storage?',
  blocking: true,
  answer: null
}
const d = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  text: 'JSON',
  sources: [],
  status: 'adopted' as const
}
const source = {
  conversationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  turnId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  messageId: 'ffffffff-ffff-4fff-8fff-ffffffffffff'
}
const requirement = {
  id: '14141414-1414-4414-8414-141414141414',
  number: 14,
  text: 'Keep logs for 30 days',
  acceptanceCriteria: [
    { id: '12121212-1212-4212-8212-121212121212', number: 12, text: 'Verify it', sources: [] }
  ],
  sources: [source],
  decisionIds: [] as string[],
  questionIds: [] as string[]
}
const revision: SpecificationRevision = {
  id: 'r',
  number: 1,
  createdAt: '',
  reviewedAt: null,
  questions: [q],
  decisions: [],
  content: {
    problem: 'Problem',
    intendedBehavior: 'Behavior',
    constraints: '',
    nonGoals: '',
    requirements: [requirement],
    sources: [],
    decisionIds: []
  }
}
const empty = { questions: [], findings: [], conversationIds: [source.conversationId] }
const optional = { ...q, blocking: false }
const answered = { ...optional, answer: 'JSON' }

test('lists concurrent blockers, unsaved edits and newer revision', () => {
  const result = specificationReadiness(
    { ...empty, questions: [q, { ...q, id: 'new' }] },
    revision,
    { displayedId: 'older', unsaved: true }
  )
  assert.deepEqual(
    result.blockers.map((c) => c.kind),
    ['unsaved', 'newer', 'blocker', 'blocker']
  )
  assert.equal(result.contextChanged, true)
  assert.equal(specificationReadiness({ ...empty, questions: [q] }, revision).contextChanged, false)
})

test('optional additions, downgrades and metadata changes require no save', () => {
  const questions = [
    { ...optional, type: 'design', reason: 'minor', link: 'url' },
    { ...optional, id: 'new' }
  ]
  const result = specificationReadiness({ ...empty, questions }, revision)
  assert.equal(result.ready, true)
  assert.equal(result.contextChanged, false)
  assert.deepEqual(
    result.conditions.map((c) => c.kind),
    ['optional', 'optional']
  )
})

test('new and reopened blockers and all answer changes are material', () => {
  const cases: [SpecificationRevision['questions'], SpecificationRevision['questions']][] = [
    [[optional], [q]],
    [[answered], [q]],
    [[q], [{ ...answered, blocking: true }]],
    [[], [answered]],
    [[answered], [{ ...answered, answer: 'CSV' }]],
    [[answered], [optional]],
    [[answered], []]
  ]
  for (const [saved, current] of cases) {
    const result = specificationReadiness(
      { ...empty, questions: current },
      { ...revision, questions: saved }
    )
    assert.equal(result.ready, false)
    assert.equal(result.contextChanged, true)
  }
})
test('compares adopted wording with the frozen revision', () => {
  const idea = { ...empty, findings: [d] }
  const covered = {
    ...revision,
    decisions: [d],
    content: {
      ...revision.content,
      decisionIds: [d.id],
      requirements: [{ ...requirement, decisionIds: [d.id] }]
    }
  }
  const added = specificationReadiness(idea, revision)
  assert.deepEqual(
    added.conditions.map((c) => c.kind),
    ['decision', 'uncovered']
  )
  assert.match(added.conditions[0].message, /added since revision 1/)
  assert.equal(specificationReadiness(idea, covered).ready, true)
  const edited = specificationReadiness({ ...empty, findings: [{ ...d, text: 'CSV' }] }, covered)
  assert.deepEqual(edited.blockers[0].comparison, { saved: 'JSON', current: 'CSV' })
  assert.deepEqual(edited.blockers[0].requirements, [{ id: requirement.id, number: 14 }])
  const withdrawn = specificationReadiness(empty, covered)
  assert.ok(withdrawn.blockers.some((c) => /withdrawn since revision 1/.test(c.message)))
  assert.equal(covered.reviewedAt, null)
})

test('a decision listed by its ID stays open until a requirement is linked to it', () => {
  const idea = { ...empty, findings: [d] }
  const listed = {
    ...revision,
    decisions: [d],
    content: { ...revision.content, decisionIds: [d.id] }
  }
  const open = specificationReadiness(idea, listed)
  assert.deepEqual(
    open.blockers.map(({ kind, subjectId }) => [kind, subjectId]),
    [['uncovered', d.id]]
  )
  assert.equal(open.contextChanged, false)
  const draft = {
    ...listed.content,
    requirements: [{ ...requirement, decisionIds: [d.id] }]
  }
  assert.equal(specificationReadiness(idea, listed, { draft }).ready, true)
})

test('a changed answer names the requirements linked to its question', () => {
  const linked = {
    ...revision,
    questions: [optional],
    content: { ...revision.content, requirements: [{ ...requirement, questionIds: [q.id] }] }
  }
  const result = specificationReadiness(
    { ...empty, questions: [{ ...optional, answer: '90 days' }] },
    linked
  )
  assert.deepEqual(
    result.blockers.map(({ kind, subjectId, requirements }) => ({ kind, subjectId, requirements })),
    [{ kind: 'answer', subjectId: q.id, requirements: [{ id: requirement.id, number: 14 }] }]
  )
})

test('problems of the text block and missing evidence only warns', () => {
  const draft = {
    ...revision.content,
    requirements: [{ ...requirement, acceptanceCriteria: [], sources: [] }]
  }
  const result = specificationReadiness(empty, revision, { draft })
  assert.deepEqual(
    result.conditions.map(({ kind, field }) => [kind, field]),
    [
      ['check', `${requirement.id}:criteria`],
      ['warning', requirement.id]
    ]
  )
  assert.equal(result.blockers.length, 1)
  assert.equal(
    specificationReadiness(empty, { ...revision, content: draft }).ready,
    false,
    'a saved revision is checked as well'
  )
})

test('a first draft is checked before anything is saved', () => {
  const result = specificationReadiness({ ...empty, questions: [q], findings: [d] }, undefined, {
    draft: { ...revision.content, problem: '' },
    unsaved: true
  })
  assert.deepEqual(
    result.blockers.map(({ kind }) => kind),
    ['unsaved', 'check', 'blocker', 'uncovered']
  )
  assert.ok(result.blockers.every(({ exclusion }) => !exclusion))
})

test('an exclusion resolves one gap until its record changes', () => {
  const idea = { ...empty, questions: [q], findings: [d] }
  const gaps = specificationReadiness(idea, { ...revision, questions: [] })
  assert.deepEqual(
    gaps.blockers.map(({ kind, exclusion }) => [kind, exclusion?.recordId]),
    [
      ['blocker', q.id],
      ['decision', undefined],
      ['uncovered', d.id]
    ]
  )
  const exclusion = { reason: 'Later', createdAt: '2027-01-01T00:00:00.000Z' }
  const excluded = {
    ...revision,
    questions: [],
    exclusions: [
      { ...exclusion, kind: 'question' as const, recordId: q.id, text: q.text, answer: null },
      { ...exclusion, kind: 'decision' as const, recordId: d.id, text: d.text, answer: null }
    ]
  }
  const resolved = specificationReadiness(idea, excluded)
  assert.equal(resolved.ready, true)
  assert.equal(resolved.contextChanged, false)
  const changed = specificationReadiness(
    { ...empty, questions: [{ ...q, answer: 'CSV' }], findings: [{ ...d, text: 'CSV' }] },
    excluded
  )
  assert.deepEqual(
    changed.blockers.map(({ kind }) => kind),
    ['answer', 'decision', 'uncovered']
  )
})

test('delivery follows only the exclusions that still apply', () => {
  const exclusion = { reason: 'Later', createdAt: '2027-01-01T00:00:00.000Z', answer: null }
  const excluded = {
    ...revision,
    decisions: [d],
    content: {
      ...revision.content,
      decisionIds: [d.id],
      requirements: [{ ...requirement, decisionIds: [d.id], questionIds: [q.id] }]
    },
    exclusions: [
      { ...exclusion, kind: 'question' as const, recordId: q.id, text: q.text },
      { ...exclusion, kind: 'decision' as const, recordId: d.id, text: d.text }
    ]
  }
  const idea = { ...empty, questions: [q], findings: [d] }
  const delivered = withoutExcludedScope(idea, excluded)
  assert.deepEqual(delivered.decisions, [])
  assert.deepEqual(delivered.content.decisionIds, [])
  assert.deepEqual(delivered.content.requirements, [requirement])

  const changed = {
    ...empty,
    questions: [{ ...q, answer: 'JSON' }],
    findings: [{ ...d, status: 'rejected' as const }]
  }
  assert.deepEqual(activeExclusions(changed, excluded), [])
  assert.deepEqual(withoutExcludedScope(changed, excluded).decisions, [d])
})
