import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SpecificationRevision } from '../../src/shared/ideas/ideas.ts'
import { specificationReadiness } from '../../src/shared/ideas/specificationReadiness.ts'

const q = { id: 'q', text: 'Storage?', blocking: true, answer: null }
const d = { id: 'd', text: 'JSON', sources: [], status: 'adopted' as const }
const revision: SpecificationRevision = {
  id: 'r',
  number: 1,
  createdAt: '',
  reviewedAt: null,
  questions: [q],
  decisions: [],
  content: {
    problem: '',
    intendedBehavior: '',
    constraints: '',
    nonGoals: '',
    requirements: [],
    sources: [],
    decisionIds: []
  }
}
const empty = { questions: [], findings: [] }
const optional = { ...q, blocking: false }
const answered = { ...optional, answer: 'JSON' }

test('lists concurrent blockers, unsaved edits and newer revision', () => {
  const result = specificationReadiness(
    { ...empty, questions: [q, { ...q, id: 'new' }] },
    revision,
    'older',
    true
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
test('compares adopted wording and links with the frozen revision', () => {
  const idea = { ...empty, findings: [d] }
  const linked = {
    ...revision,
    decisions: [d],
    content: { ...revision.content, decisionIds: ['d'] }
  }
  const added = specificationReadiness(idea, revision)
  assert.deepEqual(
    added.conditions.map((c) => c.kind),
    ['decision', 'unlinked']
  )
  assert.match(added.conditions[0].message, /added since revision 1/)
  assert.equal(specificationReadiness(idea, linked).ready, true)
  const edited = specificationReadiness({ ...empty, findings: [{ ...d, text: 'CSV' }] }, linked)
  assert.deepEqual(edited.blockers[0].comparison, { saved: 'JSON', current: 'CSV' })
  assert.match(
    specificationReadiness(empty, linked).blockers[0].message,
    /withdrawn since revision 1/
  )
  assert.equal(linked.reviewedAt, null)
})
