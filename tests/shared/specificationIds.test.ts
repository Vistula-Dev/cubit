import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { ExecutionInput } from '../../src/shared/ideas/executionInput.ts'
import type { IdeaRequirement } from '../../src/shared/ideas/ideaEvidence.ts'
import type { SpecificationRevision } from '../../src/shared/ideas/ideas.ts'
import {
  formatCriterionNumber,
  formatRequirementLabel,
  formatRequirementNumber,
  highestSpecificationCounters
} from '../../src/shared/ideas/specificationIds.ts'
import { specificationImpact } from '../../src/shared/ideas/specificationImpact.ts'
import { emptySkillMethod } from '../../src/shared/skillMethods.ts'

test('formats requirement and criterion numbers with zero-padded prefixes', () => {
  assert.equal(formatRequirementNumber(1), 'R-001')
  assert.equal(formatRequirementNumber(14), 'R-014')
  assert.equal(formatRequirementNumber(1200), 'R-1200')
  assert.equal(formatCriterionNumber(1), 'AC-001')
  assert.equal(formatCriterionNumber(12), 'AC-012')
  assert.equal(
    formatRequirementLabel({ number: 3, text: 'Keep stable numbers' }),
    'R-003 · Keep stable numbers'
  )
})

test('highestSpecificationCounters computes the maximum across counters, revisions and generated drafts', () => {
  const counters = highestSpecificationCounters({
    specificationCounters: { requirement: 2, criterion: 4 },
    revisions: [
      {
        content: {
          requirements: [{ number: 5, acceptanceCriteria: [{ number: 3 }] }]
        }
      }
    ],
    generatedSpecification: {
      content: {
        requirements: [{ number: 4, acceptanceCriteria: [{ number: 7 }] }]
      }
    }
  })
  assert.deepEqual(counters, { requirement: 5, criterion: 7 })
})

test('specificationImpact reports changes only when text, criteria, or evidence differ', () => {
  const requirementId = randomUUID()
  const criterionId = randomUUID()
  const source = {
    conversationId: randomUUID(),
    turnId: randomUUID(),
    messageId: randomUUID()
  }
  const baseRequirement: IdeaRequirement = {
    id: requirementId,
    number: 1,
    text: 'Keep stable IDs',
    acceptanceCriteria: [{ id: criterionId, number: 1, text: 'Survives restart', sources: [] }],
    sources: [],
    decisionIds: [],
    questionIds: []
  }
  const input: ExecutionInput = {
    id: randomUUID(),
    ideaId: randomUUID(),
    specificationRevisionId: randomUUID(),
    breakdownRevisionId: randomUUID(),
    ticket: {
      id: randomUUID(),
      title: 'Ticket',
      objective: 'Deliver requirement',
      exclusions: '',
      acceptanceCriteria: ['Works'],
      requirementIds: [requirementId],
      decisionIds: [],
      blockers: []
    },
    problem: 'Problem',
    intendedBehavior: 'Behavior',
    constraints: '',
    nonGoals: '',
    requirements: [baseRequirement],
    decisions: [],
    methods: {
      planning: emptySkillMethod('planning'),
      implementation: emptySkillMethod('implementation')
    },
    blockerWorkItemIds: [],
    createdAt: new Date().toISOString()
  }
  const revisionWith = (requirement: typeof baseRequirement): SpecificationRevision => ({
    id: randomUUID(),
    number: 2,
    content: {
      problem: 'Problem',
      intendedBehavior: 'Behavior',
      constraints: '',
      nonGoals: '',
      decisionIds: [],
      sources: [],
      requirements: [requirement]
    },
    questions: [],
    decisions: [],
    createdAt: new Date().toISOString(),
    reviewedAt: null
  })

  // Linking decisions or questions alone does not change accepted Work Item scope.
  assert.equal(
    specificationImpact(
      input,
      revisionWith({
        ...baseRequirement,
        decisionIds: [randomUUID()],
        questionIds: [randomUUID()]
      })
    ).classification,
    'unchanged'
  )

  // Changing requirement text or criterion text changes scope; changing only evidence is wording/evidence only.
  assert.equal(
    specificationImpact(input, revisionWith({ ...baseRequirement, text: 'Updated requirement' }))
      .classification,
    'scope_changed'
  )
  assert.equal(
    specificationImpact(
      input,
      revisionWith({
        ...baseRequirement,
        acceptanceCriteria: [{ ...baseRequirement.acceptanceCriteria[0], text: 'Updated AC' }]
      })
    ).classification,
    'scope_changed'
  )
  assert.equal(
    specificationImpact(
      input,
      revisionWith({
        ...baseRequirement,
        acceptanceCriteria: [{ ...baseRequirement.acceptanceCriteria[0], sources: [source] }]
      })
    ).classification,
    'wording_or_evidence_only'
  )
  assert.equal(
    specificationImpact(input, revisionWith({ ...baseRequirement, sources: [source] }))
      .classification,
    'wording_or_evidence_only'
  )
})
