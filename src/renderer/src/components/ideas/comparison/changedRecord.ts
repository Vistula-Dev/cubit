import type { SpecificationRecordChange } from '../../../../../shared/ideas/specificationChangeList'
import type { ComparisonSide } from '../ChangedText'

export function recordKey(side: ComparisonSide, recordId: string): string {
  return `${side}:${recordId}`
}

/** Removed text exists only in the earlier revision. Other changes are shown in the later one. */
export function changeSide({ kind, field }: SpecificationRecordChange): ComparisonSide {
  return kind === 'removed' && (field === 'record' || field === 'text') ? 'before' : 'after'
}

export function findChangedRecord(
  container: HTMLElement,
  change: SpecificationRecordChange
): HTMLElement | null {
  return container.querySelector(
    `[data-compared-record="${recordKey(changeSide(change), change.record.id)}"]`
  )
}
