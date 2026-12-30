import type { JsonValue } from '../shared/drafts.ts'
import { sameValue } from '../shared/sameValue.ts'
import { UserFacingError } from './UserFacingError.ts'

/** Refuses an edit whose fields were saved with other values after the draft had started. */
export class EditConflict extends UserFacingError {
  readonly fields: string[]

  constructor(fields: string[]) {
    super('This was changed elsewhere while you were editing. Compare the versions before saving.')
    this.fields = fields
  }
}

type FieldValues = Record<string, JsonValue | undefined>

/**
 * Throws unless every changed field still has the value its draft started from. A field that
 * already holds the new value needs no decision. A missing base counts as changed.
 */
export function assertUnchanged(saved: FieldValues, changes: FieldValues, base: FieldValues): void {
  const fields = Object.keys(changes).filter(
    (field) =>
      changes[field] !== undefined &&
      !sameValue(saved[field], changes[field]) &&
      !sameValue(saved[field], base[field])
  )
  if (fields.length) throw new EditConflict(fields)
}
