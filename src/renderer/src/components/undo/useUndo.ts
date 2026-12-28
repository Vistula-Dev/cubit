import { createContext, useContext } from 'react'

export interface UndoableAction {
  /** Says what was done. */
  message: string
  /** Does the action. A returned string is the error for the user, `null` is success. */
  run: () => Promise<string | null>
  /** Takes the action back and reports like `run`. */
  undo: () => Promise<string | null>
  /** How long Undo is offered: ten seconds unless given. Discarded text passes 30. */
  seconds?: number
}

export type PerformUndoable = (action: UndoableAction) => Promise<string | null>

export const UndoContext = createContext<PerformUndoable | null>(null)

/**
 * Does an action at once and offers Undo. Returns the error of a failed action for the caller to
 * show.
 *
 * The rule for every screen: if an action can be taken back, do it at once and offer Undo. If it
 * cannot, or if others see the result, ask first and name what is lost.
 */
export function useUndo(): PerformUndoable {
  const perform = useContext(UndoContext)
  if (!perform) throw new Error('UndoProvider is missing.')
  return perform
}
