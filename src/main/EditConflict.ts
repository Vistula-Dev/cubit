import { isDeepStrictEqual } from 'node:util'
import { UserFacingError } from './UserFacingError.ts'

/** Refuses an edit whose fields were saved with other values after the draft had started. */
export class EditConflict extends UserFacingError {
  readonly fields: string[]

  constructor(fields: string[]) {
    super('This was changed elsewhere while you were editing. Compare the versions before saving.')
    this.fields = fields
  }
}

/**
 * Throws unless every changed field still has the value its draft started from. A field that
 * already holds the new value needs no decision. A missing base counts as changed.
 */
export function assertUnchanged<T extends object>(
  saved: T,
  changes: Partial<T>,
  base: Partial<T>
): void {
  const fields = (Object.keys(changes) as (keyof T & string)[]).filter(
    (field) =>
      changes[field] !== undefined &&
      !isDeepStrictEqual(saved[field], changes[field]) &&
      !isDeepStrictEqual(saved[field], base[field])
  )
  if (fields.length) throw new EditConflict(fields)
}
