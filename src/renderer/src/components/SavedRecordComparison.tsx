import type { JsonValue } from '../../../shared/drafts'
import { CompareVersions, type ComparedFieldDefinition, type FieldValues } from './CompareVersions'
import type { VersionComparison } from './useVersionComparison'

/** Compares the draft of a Work Item or Project with what Cubit has saved in the meantime. */
export function SavedRecordComparison({
  comparison,
  name,
  saved,
  definitions,
  drafted
}: {
  comparison: VersionComparison
  name: string
  /** The latest saved value of a field. */
  saved: (field: string) => JsonValue
  definitions: Record<string, ComparedFieldDefinition>
  /** Every value the draft changes, including those that nobody else changed. */
  drafted: FieldValues
}): React.JSX.Element | null {
  const { mine, confirm, cancel } = comparison
  if (!mine) return null
  const fields = Object.entries(mine).map(([key, value]) => ({
    ...definitions[key],
    key,
    mine: value,
    other: saved(key)
  }))
  const included = Object.entries(drafted)
    .filter(([key]) => !(key in mine))
    .map(([key, value]) => ({ ...definitions[key], value }))
  return (
    <CompareVersions
      name={name}
      otherName="Saved in Cubit"
      confirmLabel="Save"
      fields={fields}
      included={included}
      onConfirm={confirm}
      onCancel={cancel}
    />
  )
}
