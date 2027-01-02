import type { HistoryDirection } from '../../../../shared/liveDrafts.ts'
import { isMac } from '../../utils/platform.ts'

/** The undo history that the fields of one shared draft use instead of their own. */
export interface DraftFieldHistory {
  subscribe: (listener: () => void) => () => void
  canStep: (direction: HistoryDirection) => boolean
  step: (direction: HistoryDirection) => void
}

const histories = new WeakMap<Element, DraftFieldHistory>()

const historyInputs: Partial<Record<string, HistoryDirection>> = {
  historyUndo: 'undo',
  historyRedo: 'redo'
}

/** The shared history of the field that holds this element, if it belongs to a shared draft. */
export function findDraftHistory(element: Element | null): DraftFieldHistory | undefined {
  for (let current = element; current; current = current.parentElement) {
    const history = histories.get(current)
    if (history) return history
  }
  return undefined
}

/** Makes everything inside the element use this history, also for Undo in the text context menu. */
export function registerDraftHistory(element: HTMLElement, history: DraftFieldHistory): () => void {
  const redirect = (event: Event, direction: HistoryDirection | undefined): void => {
    if (!direction) return
    event.preventDefault()
    event.stopPropagation()
    if (history.canStep(direction)) history.step(direction)
  }
  const onBeforeInput = (event: InputEvent): void => redirect(event, historyInputs[event.inputType])
  // Outside macOS, text fields also redo with Ctrl+Y, which is not a Cubit shortcut.
  const onKeyDown = (event: KeyboardEvent): void => {
    const plainControl = event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
    if (!isMac && plainControl && event.key.toLowerCase() === 'y') redirect(event, 'redo')
  }
  histories.set(element, history)
  element.addEventListener('beforeinput', onBeforeInput, true)
  element.addEventListener('keydown', onKeyDown, true)
  return () => {
    histories.delete(element)
    element.removeEventListener('beforeinput', onBeforeInput, true)
    element.removeEventListener('keydown', onKeyDown, true)
  }
}
