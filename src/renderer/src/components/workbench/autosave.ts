import type { FocusEvent } from 'react'

/** Marks the dialog that asks about unsaved changes. */
export const unsavedDialogProps = { 'data-unsaved-dialog': true }

/** Saves when focus leaves a field, unless Cubit is asking whether to keep its edits. */
export function saveOnBlur(save: () => unknown): (event: FocusEvent<HTMLElement>) => void {
  return ({ currentTarget, relatedTarget }) => {
    if (currentTarget.contains(relatedTarget)) return
    if (relatedTarget?.closest('[data-unsaved-dialog]')) return
    save()
  }
}
