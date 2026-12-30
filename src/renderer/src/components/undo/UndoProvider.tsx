import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { isMac } from '../../utils/platform'
import { hasOpenDialog } from '../workbench/keybindings/whenConditions'
import { ownsUndoShortcut } from '../workbench/useWorkbenchEditing'
import { UndoNotice } from './UndoNotice'
import { UndoTimer } from './UndoTimer'
import { UndoContext, type PerformUndoable, type UndoableAction } from './useUndo'

interface OpenNotice {
  id: number
  action: UndoableAction
  timer: UndoTimer
  undoing: boolean
  error: string | null
}

/** Runs `undo` on Ctrl+Z (Cmd+Z on macOS) unless the focused place has its own Undo. */
function useUndoShortcut(undo: (() => void) | undefined): void {
  useEffect(() => {
    if (!undo) return
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (!command || event.key.toLowerCase() !== 'z' || event.shiftKey || event.altKey) return
      if (event.repeat || event.defaultPrevented || hasOpenDialog()) return
      if (event.target instanceof Element && ownsUndoShortcut(event.target)) return
      // Chromium would otherwise undo the last typing in a field that no longer has the focus.
      event.preventDefault()
      undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo])
}

interface UndoNotices {
  notices: readonly OpenNotice[]
  perform: PerformUndoable
  undo: (notice: OpenNotice) => Promise<void>
  remove: (id: number) => void
}

function useUndoNotices(): UndoNotices {
  const [notices, setNotices] = useState<readonly OpenNotice[]>([])
  const lastNoticeId = useRef(0)
  // A second press can arrive before the disabled button is drawn.
  const undoingIds = useRef(new Set<number>())

  const remove = useCallback(
    (id: number): void => setNotices((open) => open.filter((notice) => notice.id !== id)),
    []
  )
  const update = (id: number, change: Pick<OpenNotice, 'undoing' | 'error'>): void =>
    setNotices((open) =>
      open.map((notice) => (notice.id === id ? { ...notice, ...change } : notice))
    )

  const perform = useCallback(
    async (action: UndoableAction): Promise<string | null> => {
      const error = await action.run()
      if (error !== null) return error
      const id = ++lastNoticeId.current
      const timer = new UndoTimer(action.seconds ?? 10, () => remove(id))
      setNotices((open) => [...open, { id, action, timer, undoing: false, error: null }])
      return null
    },
    [remove]
  )

  const undo = async ({ id, action, timer }: OpenNotice): Promise<void> => {
    if (undoingIds.current.has(id)) return
    undoingIds.current.add(id)
    // Never resumed: a failed undo stays until it is tried again or dismissed.
    timer.pause('undo')
    update(id, { undoing: true, error: null })
    const error = await action.undo().catch(() => 'The action could not be undone.')
    if (error === null) {
      remove(id)
      return
    }
    undoingIds.current.delete(id)
    update(id, { undoing: false, error })
  }

  return { notices, perform, undo, remove }
}

export function UndoProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const { notices, perform, undo, remove } = useUndoNotices()
  const newest = notices.at(-1)
  useUndoShortcut(newest && (() => void undo(newest)))

  return (
    <UndoContext.Provider value={perform}>
      {children}
      {notices.map((notice) => (
        <UndoNotice
          key={notice.id}
          message={notice.action.message}
          error={notice.error}
          undoing={notice.undoing}
          timer={notice.timer}
          onUndo={() => void undo(notice)}
          onDismiss={() => remove(notice.id)}
        />
      ))}
    </UndoContext.Provider>
  )
}
