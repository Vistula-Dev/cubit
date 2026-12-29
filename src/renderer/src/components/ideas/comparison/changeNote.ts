import type { SpecificationRecordChange } from '../../../../../shared/ideas/specificationChangeList.ts'
import { formatRequirementNumber } from '../../../../../shared/ideas/specificationIds.ts'

const relationNotes = {
  split: 'Split into',
  merged: 'Merged into',
  superseded: 'Replaced by'
}
const linkNotes = {
  evidence: 'Evidence',
  decision: 'Linked decision',
  question: 'Linked question'
}

/** Names a change that marked text cannot show, or nothing if the text already shows it. */
export function changeNote(change: SpecificationRecordChange): string | null {
  const { kind, record, field, before, after, relation } = change
  switch (field) {
    case 'text':
      return null
    case 'record':
      if (kind === 'removed' && record.type === 'decision') return 'Withdrawn'
      if (!relation?.successors.length) return null
      return `${relationNotes[relation.kind]} ${relation.successors
        .map(({ number }) => formatRequirementNumber(number))
        .join(' and ')}`
    case 'position':
      return `Moved from position ${before} to ${after}`
    case 'requirement':
      return before && typeof before === 'object' && 'number' in before
        ? `Moved from ${formatRequirementNumber(before.number)}`
        : null
    case 'answer':
      return !after ? 'Reopened' : before ? 'Answer changed' : 'Answered'
    case 'blocking':
      return after ? 'Now blocking' : 'No longer blocking'
    default:
      return `${linkNotes[field]} ${kind}`
  }
}
