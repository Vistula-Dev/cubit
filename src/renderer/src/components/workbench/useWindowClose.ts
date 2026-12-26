import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { TabDetach } from './useTabDetach'
import type { TabGuards } from './useTabGuards'
import {
  saveWorkbenchSession,
  workbenchSessionId,
  type useWorkbenchSession
} from './useWorkbenchSession'

/** Closes the window once its unsaved changes are settled and its tabs are saved. */
export function useWindowClose({
  session,
  getSession,
  protect,
  isDetaching,
  onError
}: Pick<ReturnType<typeof useWorkbenchSession>, 'session' | 'getSession'> &
  Pick<TabGuards, 'protect'> &
  Pick<TabDetach, 'isDetaching'> & { onError: (error: string) => void }): void {
  const [closing, setClosing] = useState(false)
  const saving = useRef(false)
  const latest = useRef({ session, protect, isDetaching })
  useLayoutEffect(() => {
    latest.current = { session, protect, isDetaching }
  }, [session, protect, isDetaching])
  useEffect(
    () =>
      window.api.workspace.onCloseRequested(() => {
        const { session, protect, isDetaching } = latest.current
        if (isDetaching()) return
        protect(session.tabs, () => setClosing(true))
      }),
    []
  )
  useEffect(() => {
    if (!closing || saving.current) return
    saving.current = true
    void saveWorkbenchSession(workbenchSessionId(), getSession())
      .then(() => window.api.workspace.close())
      .then((reply) => {
        if (!reply.ok) onError(reply.error)
      })
      .catch(() => onError('Could not save the floating window. Keep it open and retry.'))
      .finally(() => {
        saving.current = false
        setClosing(false)
      })
  }, [closing, getSession, onError])
}
