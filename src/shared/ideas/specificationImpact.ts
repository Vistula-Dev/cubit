import type { ExecutionInput } from './executionInput.ts'
import type { BreakdownContent } from './ideaDelivery.ts'
import type { IdeaCriterion } from './ideaEvidence.ts'
import type { IdeaSource, SpecificationRevision } from './ideas.ts'
import { formatCriterionNumber, formatRequirementNumber } from './specificationIds.ts'

export type SpecificationImpactClassification =
  | 'unchanged'
  | 'wording_or_evidence_only'
  | 'scope_changed'
  | 'reference_removed'
  | 'new_scope_without_work'
  | 'needs_assessment'

export type SpecificationDifferenceKind =
  'wording_or_evidence_only' | 'scope_changed' | 'reference_removed' | 'needs_assessment'

export type SpecificationImpactRecord =
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals' | 'requirement' | 'decision'

export type SpecificationImpactField = 'text' | 'acceptanceCriteria' | 'evidence' | 'reference'

export interface SpecificationImpactDifference {
  record: SpecificationImpactRecord
  recordId?: string
  label: string
  field: SpecificationImpactField
  oldText: string
  newText: string
  oldSources?: IdeaSource[]
  newSources?: IdeaSource[]
  kind: SpecificationDifferenceKind
}

export interface SpecificationImpactResult {
  classification: Exclude<SpecificationImpactClassification, 'new_scope_without_work'>
  differences: SpecificationImpactDifference[]
  removedReferences: SpecificationImpactDifference[]
}

export interface UncoveredScopeItem {
  record: 'requirement' | 'decision'
  recordId: string
  number?: number
  text: string
  acceptanceCriteria: IdeaCriterion[]
  sources: IdeaSource[]
  kind: 'new_scope_without_work'
}

const classificationLabels: Record<SpecificationImpactClassification, string> = {
  unchanged: 'Unchanged',
  wording_or_evidence_only: 'Wording or evidence only',
  scope_changed: 'Scope changed',
  reference_removed: 'Reference removed',
  new_scope_without_work: 'New scope without work',
  needs_assessment: 'Needs your assessment'
}

const classificationPriority: Record<
  Exclude<SpecificationImpactClassification, 'new_scope_without_work'>,
  number
> = {
  unchanged: 0,
  wording_or_evidence_only: 1,
  needs_assessment: 2,
  scope_changed: 3,
  reference_removed: 4
}

export function specificationImpactLabel(
  classification: SpecificationImpactClassification
): string {
  return classificationLabels[classification]
}

export function specificationImpactTriggerLabels(impact: SpecificationImpactResult): string[] {
  if (impact.classification === 'unchanged') return []
  return [
    ...new Set(
      impact.differences
        .filter((difference) => difference.kind === impact.classification)
        .map((difference) => difference.label)
    )
  ]
}

function shortRecordName(text: string): string {
  return text.length > 48 ? `${text.slice(0, 47)}…` : text
}

/** Strips pure whitespace, line breaks, and non-semantic emphasis/heading wrappers. */
function normalizeFormatting(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*>\s?/, ''))
    .join(' ')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|[\s([{'".,;:!?])([*_`])(?=\S)([^`*_]+?)(?<=\S)\2(?=$|[\s)\]}'".,;:!?])/g, '$1$3')
    .replace(/\s+/g, ' ')
    .trim()
}

function isFormattingOnlyChange(before: string, after: string): boolean {
  return before !== after && normalizeFormatting(before) === normalizeFormatting(after)
}

function sourceKey(source: IdeaSource): string {
  return `${source.conversationId}:${source.turnId}:${source.messageId}`
}

function sourcesEqual(before: IdeaSource[], after: IdeaSource[]): boolean {
  const left = [...new Set(before.map(sourceKey))].sort()
  const right = [...new Set(after.map(sourceKey))].sort()
  return left.length === right.length && left.every((key, index) => key === right[index])
}

function uniqueSources(groups: IdeaSource[][]): IdeaSource[] {
  return [...new Map(groups.flat().map((source) => [sourceKey(source), source])).values()]
}

function evidenceSummary(sources: IdeaSource[]): string {
  return sources.length === 1 ? '1 evidence link' : `${sources.length} evidence links`
}

function formatCriteria(criteria: IdeaCriterion[]): string {
  return criteria
    .map((criterion) => `• ${formatCriterionNumber(criterion.number)} ${criterion.text}`)
    .join('\n')
}

function criteriaTextEqual(before: IdeaCriterion[], after: IdeaCriterion[]): boolean {
  return (
    before.length === after.length &&
    before.every((item, index) => item.id === after[index].id && item.text === after[index].text)
  )
}

function criteriaTextFormattingOnly(before: IdeaCriterion[], after: IdeaCriterion[]): boolean {
  return (
    before.length === after.length &&
    before.every(
      (item, index) =>
        item.id === after[index].id &&
        (item.text === after[index].text || isFormattingOnlyChange(item.text, after[index].text))
    )
  )
}

function criteriaEvidenceChanged(before: IdeaCriterion[], after: IdeaCriterion[]): boolean {
  const currentById = new Map(after.map((item) => [item.id, item]))
  return before.some((item) => {
    const current = currentById.get(item.id)
    return current ? !sourcesEqual(item.sources, current.sources) : false
  })
}

function sharedFieldDifferences(
  input: ExecutionInput,
  revision: SpecificationRevision
): SpecificationImpactDifference[] {
  const fields: Array<{
    record: 'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
    label: string
    oldText: string
    newText: string
  }> = [
    {
      record: 'problem',
      label: 'Problem',
      oldText: input.problem,
      newText: revision.content.problem
    },
    {
      record: 'intendedBehavior',
      label: 'Intended behavior',
      oldText: input.intendedBehavior,
      newText: revision.content.intendedBehavior
    },
    {
      record: 'constraints',
      label: 'Shared constraints',
      oldText: input.constraints,
      newText: revision.content.constraints
    },
    {
      record: 'nonGoals',
      label: 'Non-goals / exclusions',
      oldText: input.nonGoals,
      newText: revision.content.nonGoals
    }
  ]
  const differences: SpecificationImpactDifference[] = []
  for (const field of fields) {
    if (field.oldText === field.newText) continue
    differences.push({
      record: field.record,
      label: field.label,
      field: 'text',
      oldText: field.oldText,
      newText: field.newText,
      kind: isFormattingOnlyChange(field.oldText, field.newText)
        ? 'wording_or_evidence_only'
        : 'needs_assessment'
    })
  }
  return differences
}

interface LinkedRecord {
  id: string
  number?: number
  text: string
  sources: IdeaSource[]
  acceptanceCriteria?: IdeaCriterion[]
}

function linkedRecordTitle(record: 'requirement' | 'decision', accepted: LinkedRecord): string {
  const prefix =
    record === 'requirement' && accepted.number !== undefined
      ? `Requirement ${formatRequirementNumber(accepted.number)}`
      : record === 'requirement'
        ? 'Requirement'
        : 'Decision'
  return `${prefix} “${shortRecordName(accepted.text)}”`
}

function linkedRecordDifferences(
  record: 'requirement' | 'decision',
  acceptedRecords: LinkedRecord[],
  ticketIds: string[],
  currentRecords: LinkedRecord[]
): SpecificationImpactDifference[] {
  const differences: SpecificationImpactDifference[] = []
  const acceptedById = new Map(acceptedRecords.map((item) => [item.id, item]))
  const currentById = new Map(currentRecords.map((item) => [item.id, item]))
  const referencedIds = [...new Set([...acceptedRecords.map(({ id }) => id), ...ticketIds])]

  for (const id of referencedIds) {
    const accepted = acceptedById.get(id)
    const current = currentById.get(id)
    if (!current) {
      const text = accepted?.text ?? id
      differences.push({
        record,
        recordId: id,
        label: `Removed ${record}: ${text}`,
        field: 'reference',
        oldText: text,
        newText: '',
        kind: 'reference_removed'
      })
      continue
    }
    if (!accepted) continue
    const recordTitle = linkedRecordTitle(record, accepted)
    if (accepted.text !== current.text) {
      differences.push({
        record,
        recordId: id,
        label: `${recordTitle} text`,
        field: 'text',
        oldText: accepted.text,
        newText: current.text,
        kind: isFormattingOnlyChange(accepted.text, current.text)
          ? 'wording_or_evidence_only'
          : 'scope_changed'
      })
    }
    if (
      accepted.acceptanceCriteria &&
      current.acceptanceCriteria &&
      !criteriaTextEqual(accepted.acceptanceCriteria, current.acceptanceCriteria)
    ) {
      differences.push({
        record,
        recordId: id,
        label: `${recordTitle} acceptance criteria`,
        field: 'acceptanceCriteria',
        oldText: formatCriteria(accepted.acceptanceCriteria),
        newText: formatCriteria(current.acceptanceCriteria),
        kind: criteriaTextFormattingOnly(accepted.acceptanceCriteria, current.acceptanceCriteria)
          ? 'wording_or_evidence_only'
          : 'scope_changed'
      })
    }
    const oldAllSources = uniqueSources([
      accepted.sources,
      ...(accepted.acceptanceCriteria?.map((item) => item.sources) ?? [])
    ])
    const newAllSources = uniqueSources([
      current.sources,
      ...(current.acceptanceCriteria?.map((item) => item.sources) ?? [])
    ])
    const evidenceChanged =
      !sourcesEqual(accepted.sources, current.sources) ||
      (accepted.acceptanceCriteria &&
        current.acceptanceCriteria &&
        criteriaEvidenceChanged(accepted.acceptanceCriteria, current.acceptanceCriteria))
    if (evidenceChanged) {
      differences.push({
        record,
        recordId: id,
        label: `${recordTitle} evidence`,
        field: 'evidence',
        oldText: evidenceSummary(oldAllSources),
        newText: evidenceSummary(newAllSources),
        oldSources: oldAllSources,
        newSources: newAllSources,
        kind: 'wording_or_evidence_only'
      })
    }
  }
  return differences
}

export function specificationImpact(
  input: ExecutionInput,
  revision: SpecificationRevision
): SpecificationImpactResult {
  const differences = [
    ...linkedRecordDifferences(
      'requirement',
      input.requirements,
      input.ticket.requirementIds,
      revision.content.requirements
    ),
    ...linkedRecordDifferences(
      'decision',
      input.decisions,
      input.ticket.decisionIds,
      revision.decisions
    ),
    ...sharedFieldDifferences(input, revision)
  ]
  let classification: SpecificationImpactResult['classification'] = 'unchanged'
  for (const difference of differences) {
    if (classificationPriority[difference.kind] > classificationPriority[classification])
      classification = difference.kind
  }
  return {
    classification,
    differences,
    removedReferences: differences.filter((difference) => difference.kind === 'reference_removed')
  }
}

export function uncoveredSpecificationScope(
  revision: SpecificationRevision,
  acceptedInputs: ExecutionInput[],
  deferrals: BreakdownContent['deferrals'] = []
): UncoveredScopeItem[] {
  const coveredRequirements = new Set<string>()
  const coveredDecisions = new Set<string>()
  for (const input of acceptedInputs) {
    for (const id of input.ticket.requirementIds) coveredRequirements.add(id)
    for (const requirement of input.requirements) coveredRequirements.add(requirement.id)
    for (const id of input.ticket.decisionIds) coveredDecisions.add(id)
    for (const decision of input.decisions) coveredDecisions.add(decision.id)
  }
  const deferred = new Set(
    deferrals.filter((deferral) => deferral.kind === 'deferred').map((d) => d.requirementId)
  )
  const uncoveredRequirements: UncoveredScopeItem[] = revision.content.requirements
    .filter(
      (requirement) => !coveredRequirements.has(requirement.id) && !deferred.has(requirement.id)
    )
    .map((requirement) => ({
      record: 'requirement',
      recordId: requirement.id,
      number: requirement.number,
      text: requirement.text,
      acceptanceCriteria: requirement.acceptanceCriteria,
      sources: requirement.sources,
      kind: 'new_scope_without_work'
    }))
  const uncoveredDecisions: UncoveredScopeItem[] = revision.decisions
    .filter((decision) => !coveredDecisions.has(decision.id))
    .map((decision) => ({
      record: 'decision',
      recordId: decision.id,
      text: decision.text,
      acceptanceCriteria: [],
      sources: decision.sources,
      kind: 'new_scope_without_work'
    }))
  return [...uncoveredRequirements, ...uncoveredDecisions]
}
