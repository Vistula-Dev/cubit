import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { Idea, SpecificationRevision } from '../../src/shared/ideas/ideas.ts'
import {
  specificationHasChanges,
  specificationTextChanged
} from '../../src/shared/ideas/specificationChanges.ts'
import {
  emptySpecificationDraft,
  specificationDraftSchema,
  specificationProblems,
  withIdeaContext,
  type SpecificationDraft
} from '../../src/shared/ideas/specificationDraft.ts'

const requirementId = '11111111-1111-4111-8111-111111111111'
const criterionId = '22222222-2222-4222-8222-222222222222'
const adoptedId = '33333333-3333-4333-8333-333333333333'
const withdrawnId = '44444444-4444-4444-8444-444444444444'

function draft(change: (draft: SpecificationDraft) => void = () => {}): SpecificationDraft {
  const value: SpecificationDraft = {
    problem: 'Slow sign-in',
    intendedBehavior: 'Fast sign-in',
    constraints: '',
    nonGoals: '',
    decisionIds: [],
    sources: [],
    requirements: [
      {
        id: requirementId,
        number: 1,
        text: 'Use passkeys',
        acceptanceCriteria: [{ id: criterionId, number: 1, text: 'Works offline', sources: [] }],
        sources: [],
        decisionIds: [],
        questionIds: []
      }
    ]
  }
  change(value)
  return value
}

const idea = { findings: [], questions: [] } as unknown as Idea
const revision = {
  number: 1,
  content: draft(),
  questions: [],
  decisions: []
} as unknown as SpecificationRevision

test('a draft may leave every text and list empty', () => {
  const unfinished = draft((value) => {
    value.problem = ''
    value.requirements[0].text = ''
    value.requirements[0].acceptanceCriteria[0].text = ''
  })
  assert.deepEqual(specificationDraftSchema.parse(unfinished), unfinished)
  const withoutCriteria = draft((value) => {
    value.requirements[0].acceptanceCriteria = []
  })
  assert.deepEqual(specificationDraftSchema.parse(withoutCriteria), withoutCriteria)
  assert.deepEqual(specificationDraftSchema.parse(emptySpecificationDraft), emptySpecificationDraft)
})

test('a complete draft has no problems', () => {
  assert.deepEqual(specificationProblems(draft()), [])
})

test('every missing field is named at once with the field to focus', () => {
  const unfinished = draft((value) => {
    value.problem = ' '
    value.requirements[0].acceptanceCriteria[0].text = ''
    value.requirements.push({
      ...value.requirements[0],
      id: adoptedId,
      number: 2,
      text: '',
      acceptanceCriteria: []
    })
  })
  assert.deepEqual(specificationProblems(unfinished), [
    { field: 'problem', message: 'Problem is missing' },
    { field: criterionId, message: 'R-001 · Criterion AC-001 is missing' },
    { field: adoptedId, message: 'Requirement R-002 is missing' },
    { field: `${adoptedId}:criteria`, message: 'R-002 · Acceptance criterion is missing' }
  ])
  assert.deepEqual(specificationProblems(draft((value) => (value.requirements = []))), [
    { field: 'requirements', message: 'Requirement is missing' }
  ])
})

test('text over the limit is reported as too long, not missing', () => {
  assert.deepEqual(
    specificationProblems(draft((value) => (value.constraints = 'x'.repeat(100_001)))),
    [{ field: 'constraints', message: 'Constraints is too long' }]
  )
})

test('an unfinished edit is a change and reverting it by hand is not', () => {
  const cleared = draft((value) => {
    value.requirements[0].acceptanceCriteria[0].text = ''
  })
  assert.equal(specificationTextChanged(cleared, revision), true)
  assert.equal(specificationHasChanges(cleared, idea, revision), true)
  assert.equal(specificationHasChanges(draft(), idea, revision), false)
})

test('a first draft is unchanged until it holds text', () => {
  const blank = draft((value) => {
    value.problem = ''
    value.intendedBehavior = ' '
    value.requirements[0].text = ''
    value.requirements[0].acceptanceCriteria[0].text = ''
  })
  assert.equal(specificationHasChanges(blank, idea, undefined), false)
  assert.equal(specificationHasChanges({ ...blank, problem: 'S' }, idea, undefined), true)
})

test('a draft follows the adopted decisions of its Idea and drops withdrawn links', () => {
  const linked = draft((value) => {
    value.requirements[0].decisionIds = [adoptedId, withdrawnId]
  })
  const current = withIdeaContext(linked, {
    questions: [],
    findings: [
      { id: adoptedId, text: 'Use FIDO', sources: [], status: 'adopted' },
      { id: withdrawnId, text: 'Use SMS', sources: [], status: 'rejected' }
    ]
  })
  assert.deepEqual(current.decisionIds, [adoptedId])
  assert.deepEqual(current.requirements[0].decisionIds, [adoptedId])
})

test('line endings are normalized so an unedited draft stays unchanged', () => {
  const parsed = specificationDraftSchema.parse(draft((value) => (value.problem = 'a\r\nb')))
  assert.equal(parsed.problem, 'a\nb')
})
