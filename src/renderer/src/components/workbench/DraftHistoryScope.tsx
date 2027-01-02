import { useCallback, type ReactNode } from 'react'
import { registerDraftHistory, type DraftFieldHistory } from './draftHistory'

/** Lets a field of a shared draft undo the edits of every view instead of only its own. */
export function DraftHistoryScope({
  history,
  children
}: {
  history: DraftFieldHistory
  children: ReactNode
}): React.JSX.Element {
  const register = useCallback(
    (element: HTMLDivElement) => registerDraftHistory(element, history),
    [history]
  )
  return (
    <div ref={register} className="contents">
      {children}
    </div>
  )
}
