import type { JsonValue } from '../../../shared/drafts'
import { CompareVersions, type ComparedFieldDefinition } from './CompareVersions'
import type { DraftChange } from './workbench/tabContext'
import type { VersionComparison } from './useVersionComparison'

/** Compares the draft of a Work Item or Project with what Cubit has saved in the meantime. */
export function SavedRecordComparison({
  comparison,
  name,
  saved,
  definitions,
  changes
}: {
  comparison: VersionComparison
  name: string
  /** The latest saved value of a field. */
  saved: (field: string) => JsonValue
  definitions: Record<string, ComparedFieldDefinition>
  /** Everything the draft changes, for naming the fields that are saved along. */
  changes: DraftChange[]
}): React.JSX.Element | null {
  const { mine, confirm, cancel } = comparison
  if (!mine) return null
  const fields = Object.entries(mine).map(([key, value]) => ({
    ...definitions[key],
    key,
    mine: value,
    other: saved(key)
  }))
  const compared = new Set(fields.map(({ label }) => label))
  return (
    <CompareVersions
      name={name}
      otherName="Saved in Cubit"
      confirmLabel="Save"
      fields={fields}
      alsoIncluded={changes.map(({ label }) => label).filter((label) => !compared.has(label))}
      onConfirm={confirm}
      onCancel={cancel}
    />
  )
}
