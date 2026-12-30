import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { ExecutionInput } from '../../src/shared/ideas/executionInput.ts'
import type { IdeaCriterion, IdeaRequirement } from '../../src/shared/ideas/ideaEvidence.ts'
import type { IdeaSource, SpecificationRevision } from '../../src/shared/ideas/ideas.ts'
import { emptySkillMethod } from '../../src/shared/skillMethods.ts'
import {
  specificationImpact,
  specificationImpactLabel,
  specificationImpactTriggerLabels,
  uncoveredSpecificationScope
} from '../../src/shared/ideas/specificationImpact.ts'

function source(): IdeaSource {
  return { conversationId: randomUUID(), turnId: randomUUID(), messageId: randomUUID() }
}

function criterion(number: number, text: string, sources: IdeaSource[] = []): IdeaCriterion {
  return { id: randomUUID(), number, text, sources }
}

function requirement(
  number: number,
  text: string,
  acceptanceCriteria: IdeaCriterion[],
  sources: IdeaSource[] = []
): IdeaRequirement {
  return {
    id: randomUUID(),
    number,
    text,
    acceptanceCriteria,
    sources,
    decisionIds: [],
    questionIds: []
  }
}

function makeFixture(): {
  historyReqId: string
  emailReqId: string
  decisionId: string
  revision: SpecificationRevision
  historyInput: ExecutionInput
  emailInput: ExecutionInput
} {
  const ideaId = randomUUID()
  const revisionId = randomUUID()
  const breakdownRevisionId = randomUUID()
  const decisionId = randomUUID()
  const initialSource = source()
  const historyReq = requirement(
    1,
    'Keep 30 days of usage history',
    [criterion(1, 'History shows the last 30 days')],
    [initialSource]
  )
  const emailReq = requirement(2, 'Send email digest', [
    criterion(2, 'Email digest is delivered daily')
  ])
  const decision = {
    id: decisionId,
    text: 'Store history locally',
    sources: [initialSource]
  }
  const revision: SpecificationRevision = {
    id: revisionId,
    number: 5,
    content: {
      problem: 'Users lack usage history',
      intendedBehavior: 'Display recent usage history',
      requirements: [historyReq, emailReq],
      constraints: 'Keep data local',
      nonGoals: 'No cloud sync',
      decisionIds: [decisionId],
      sources: [initialSource]
    },
    questions: [],
    decisions: [decision],
    createdAt: '2026-01-01T00:00:00.000Z',
    reviewedAt: '2026-01-01T00:10:00.000Z'
  }
  const methods = {
    planning: emptySkillMethod('planning'),
    implementation: emptySkillMethod('implementation')
  }
  const historyInput: ExecutionInput = {
    id: randomUUID(),
    ideaId,
    specificationRevisionId: revisionId,
    breakdownRevisionId,
    ticket: {
      id: randomUUID(),
      title: 'Usage history retention',
      objective: 'Retain 30 days of usage history',
      exclusions: 'No email digest',
      acceptanceCriteria: ['History shows the last 30 days'],
      requirementIds: [historyReq.id],
      decisionIds: [decisionId],
      blockers: []
    },
    problem: revision.content.problem,
    intendedBehavior: revision.content.intendedBehavior,
    constraints: revision.content.constraints,
    nonGoals: revision.content.nonGoals,
    requirements: [structuredClone(historyReq)],
    decisions: [structuredClone(decision)],
    methods,
    blockerWorkItemIds: [],
    createdAt: '2026-01-01T00:15:00.000Z'
  }
  const emailInput: ExecutionInput = {
    ...structuredClone(historyInput),
    id: randomUUID(),
    ticket: {
      id: randomUUID(),
      title: 'Email digest',
      objective: 'Send daily email digest',
      exclusions: 'No usage retention',
      acceptanceCriteria: ['Email digest is delivered daily'],
      requirementIds: [emailReq.id],
      decisionIds: [],
      blockers: []
    },
    requirements: [structuredClone(emailReq)],
    decisions: []
  }
  return {
    historyReqId: historyReq.id,
    emailReqId: emailReq.id,
    decisionId,
    revision,
    historyInput,
    emailInput
  }
}

function nextRevision(
  revision: SpecificationRevision,
  change: (copy: SpecificationRevision) => void
): SpecificationRevision {
  const copy = structuredClone(revision)
  copy.id = randomUUID()
  copy.number = revision.number + 1
  change(copy)
  return copy
}

test('classifies unchanged Work Items and isolates requirement scope changes to affected items', () => {
  const { historyReqId, revision, historyInput, emailInput } = makeFixture()
  const rev6 = nextRevision(revision, (copy) => {
    const req = copy.content.requirements.find(({ id }) => id === historyReqId)!
    req.text = 'Keep 90 days of usage history'
    req.acceptanceCriteria[0].text = 'History shows the last 90 days'
  })

  const historyImpact = specificationImpact(historyInput, rev6)
  assert.equal(historyImpact.classification, 'scope_changed')
  assert.equal(specificationImpactLabel(historyImpact.classification), 'Scope changed')
  assert.equal(historyImpact.differences.length, 2)
  assert.deepEqual(
    historyImpact.differences.map(({ record, field, oldText, newText, kind }) => ({
      record,
      field,
      oldText,
      newText,
      kind
    })),
    [
      {
        record: 'requirement',
        field: 'text',
        oldText: 'Keep 30 days of usage history',
        newText: 'Keep 90 days of usage history',
        kind: 'scope_changed'
      },
      {
        record: 'requirement',
        field: 'acceptanceCriteria',
        oldText: '• AC-001 History shows the last 30 days',
        newText: '• AC-001 History shows the last 90 days',
        kind: 'scope_changed'
      }
    ]
  )
  assert.deepEqual(specificationImpactTriggerLabels(historyImpact), [
    'Requirement R-001 “Keep 30 days of usage history” text',
    'Requirement R-001 “Keep 30 days of usage history” acceptance criteria'
  ])

  const emailImpact = specificationImpact(emailInput, rev6)
  assert.equal(emailImpact.classification, 'unchanged')
  assert.equal(specificationImpactLabel(emailImpact.classification), 'Unchanged')
  assert.deepEqual(emailImpact.differences, [])
})

test('marks evidence-only (requirement or criterion) and formatting-only edits as wording or evidence only', () => {
  const { historyReqId, revision, historyInput } = makeFixture()
  const extraEvidence = source()
  const evidenceOnly = nextRevision(revision, (copy) => {
    const req = copy.content.requirements.find(({ id }) => id === historyReqId)!
    req.sources.push(extraEvidence)
  })

  const evidenceImpact = specificationImpact(historyInput, evidenceOnly)
  assert.equal(evidenceImpact.classification, 'wording_or_evidence_only')
  assert.equal(specificationImpactLabel(evidenceImpact.classification), 'Wording or evidence only')
  assert.equal(evidenceImpact.differences.length, 1)
  assert.equal(evidenceImpact.differences[0].record, 'requirement')
  assert.equal(evidenceImpact.differences[0].field, 'evidence')
  assert.equal(evidenceImpact.differences[0].kind, 'wording_or_evidence_only')
  assert.equal(evidenceImpact.differences[0].oldSources?.length, 1)
  assert.equal(evidenceImpact.differences[0].newSources?.length, 2)

  const criterionEvidenceOnly = nextRevision(revision, (copy) => {
    const req = copy.content.requirements.find(({ id }) => id === historyReqId)!
    req.acceptanceCriteria[0].sources.push(extraEvidence)
  })
  assert.equal(
    specificationImpact(historyInput, criterionEvidenceOnly).classification,
    'wording_or_evidence_only'
  )

  const formattingOnly = nextRevision(revision, (copy) => {
    copy.content.constraints = '**Keep**  data\nlocal'
    const req = copy.content.requirements.find(({ id }) => id === historyReqId)!
    req.text = '  Keep  30 days of usage history  '
  })

  const formattingImpact = specificationImpact(historyInput, formattingOnly)
  assert.equal(formattingImpact.classification, 'wording_or_evidence_only')
  assert.equal(formattingImpact.differences.length, 2)
  assert.ok(formattingImpact.differences.every((d) => d.kind === 'wording_or_evidence_only'))
})

test('requires user assessment for non-formatting edits to shared constraints or non-goals', () => {
  const { revision, historyInput } = makeFixture()
  const typoFix = nextRevision(revision, (copy) => {
    copy.content.constraints = 'Keep data locally'
    copy.content.nonGoals = 'No cloud sync or remote telemetry'
  })

  const impact = specificationImpact(historyInput, typoFix)
  assert.equal(impact.classification, 'needs_assessment')
  assert.equal(specificationImpactLabel(impact.classification), 'Needs your assessment')
  assert.deepEqual(
    impact.differences.map(({ record, oldText, newText, kind }) => ({
      record,
      oldText,
      newText,
      kind
    })),
    [
      {
        record: 'constraints',
        oldText: 'Keep data local',
        newText: 'Keep data locally',
        kind: 'needs_assessment'
      },
      {
        record: 'nonGoals',
        oldText: 'No cloud sync',
        newText: 'No cloud sync or remote telemetry',
        kind: 'needs_assessment'
      }
    ]
  )
  assert.deepEqual(specificationImpactTriggerLabels(impact), [
    'Shared constraints',
    'Non-goals / exclusions'
  ])
})

test('classifies removed linked requirements and decisions and names the broken references', () => {
  const { emailReqId, decisionId, revision, historyInput, emailInput } = makeFixture()
  const rev6 = nextRevision(revision, (copy) => {
    copy.content.requirements = copy.content.requirements.filter(({ id }) => id !== emailReqId)
    copy.decisions = copy.decisions.filter(({ id }) => id !== decisionId)
    copy.content.decisionIds = copy.content.decisionIds.filter((id) => id !== decisionId)
  })

  const emailImpact = specificationImpact(emailInput, rev6)
  assert.equal(emailImpact.classification, 'reference_removed')
  assert.equal(specificationImpactLabel(emailImpact.classification), 'Reference removed')
  assert.equal(emailImpact.removedReferences.length, 1)
  assert.deepEqual(emailImpact.removedReferences[0], {
    record: 'requirement',
    recordId: emailReqId,
    label: 'Removed requirement: Send email digest',
    field: 'reference',
    oldText: 'Send email digest',
    newText: '',
    kind: 'reference_removed'
  })

  const decisionImpact = specificationImpact(historyInput, rev6)
  assert.equal(decisionImpact.classification, 'reference_removed')
  assert.equal(decisionImpact.removedReferences.length, 1)
  assert.equal(decisionImpact.removedReferences[0].record, 'decision')
  assert.equal(decisionImpact.removedReferences[0].recordId, decisionId)
  assert.equal(decisionImpact.removedReferences[0].oldText, 'Store history locally')
})

test('detects new uncovered requirements and decisions even when every existing Work Item is unchanged', () => {
  const { revision, historyInput, emailInput } = makeFixture()
  const timezoneCriterion = criterion(3, 'Timestamps render in the chosen timezone')
  const timezoneReq = requirement(3, 'Allow users to set a timezone preference', [
    timezoneCriterion
  ])
  const newDecisionId = randomUUID()
  const rev6 = nextRevision(revision, (copy) => {
    copy.content.requirements.push(timezoneReq)
    copy.content.decisionIds.push(newDecisionId)
    copy.decisions.push({
      id: newDecisionId,
      text: 'Store timestamps in UTC',
      sources: []
    })
  })

  assert.equal(specificationImpact(historyInput, rev6).classification, 'unchanged')
  assert.equal(specificationImpact(emailInput, rev6).classification, 'unchanged')

  const uncovered = uncoveredSpecificationScope(rev6, [historyInput, emailInput])
  assert.equal(uncovered.length, 2)
  assert.deepEqual(uncovered[0], {
    record: 'requirement',
    recordId: timezoneReq.id,
    number: 3,
    text: 'Allow users to set a timezone preference',
    acceptanceCriteria: [timezoneCriterion],
    sources: [],
    kind: 'new_scope_without_work'
  })
  assert.deepEqual(uncovered[1], {
    record: 'decision',
    recordId: newDecisionId,
    text: 'Store timestamps in UTC',
    acceptanceCriteria: [],
    sources: [],
    kind: 'new_scope_without_work'
  })
  assert.equal(specificationImpactLabel(uncovered[0].kind), 'New scope without work')

  const deferred = uncoveredSpecificationScope(
    rev6,
    [historyInput, emailInput],
    [{ requirementId: timezoneReq.id, kind: 'deferred', reason: 'Planned for next milestone' }]
  )
  assert.deepEqual(
    deferred.map((item) => item.recordId),
    [newDecisionId]
  )
})

test('does not classify strikethrough, sign flips, or identifier edits as harmless formatting', () => {
  const { historyReqId, decisionId, revision, historyInput } = makeFixture()
  const secondSource = source()
  const reordered = nextRevision(revision, (copy) => {
    const req = copy.content.requirements.find(({ id }) => id === historyReqId)!
    req.sources = [req.sources[0], secondSource]
  })
  const inputWithTwoSources = structuredClone(historyInput)
  inputWithTwoSources.requirements[0].sources = [
    secondSource,
    historyInput.requirements[0].sources[0]
  ]
  assert.equal(specificationImpact(inputWithTwoSources, reordered).classification, 'unchanged')

  const decisionEvidence = nextRevision(revision, (copy) => {
    copy.decisions.find(({ id }) => id === decisionId)!.sources.push(secondSource)
  })
  assert.equal(
    specificationImpact(historyInput, decisionEvidence).classification,
    'wording_or_evidence_only'
  )

  const strikethrough = nextRevision(revision, (copy) => {
    copy.content.requirements.find(({ id }) => id === historyReqId)!.text =
      '~~Keep 30 days of usage history~~'
  })
  assert.equal(specificationImpact(historyInput, strikethrough).classification, 'scope_changed')

  const signFlipInput = structuredClone(historyInput)
  signFlipInput.constraints = '- 30 minutes offset'
  const signFlipRev = nextRevision(revision, (copy) => {
    copy.content.constraints = '+ 30 minutes offset'
  })
  assert.equal(specificationImpact(signFlipInput, signFlipRev).classification, 'needs_assessment')

  const identifierEdit = nextRevision(revision, (copy) => {
    copy.content.constraints = 'Keep data_local'
  })
  const identifierInput = structuredClone(historyInput)
  identifierInput.constraints = 'Keep datalocal'
  assert.equal(
    specificationImpact(identifierInput, identifierEdit).classification,
    'needs_assessment'
  )

  const combined = nextRevision(revision, (copy) => {
    copy.content.constraints = 'Keep data encrypted locally'
    copy.decisions.find(({ id }) => id === decisionId)!.text = 'Store encrypted history locally'
  })
  const combinedImpact = specificationImpact(historyInput, combined)
  assert.equal(combinedImpact.classification, 'scope_changed')
  assert.deepEqual(specificationImpactTriggerLabels(combinedImpact), [
    'Decision “Store history locally” text'
  ])
})
