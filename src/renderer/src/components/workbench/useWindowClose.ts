import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { finishSharedAttachments } from '../conversations/composer/sharedAttachments'
import { closeWorkbenchTabs } from './workbenchActions'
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
  setSession,
  protect,
  transferring,
  onError
}: Pick<ReturnType<typeof useWorkbenchSession>, 'session' | 'getSession' | 'setSession'> &
  Pick<TabGuards, 'protect'> &
  Pick<TabDetach, 'transferring'> & { onError: (error: string) => void }): void {
  const [closing, setClosing] = useState(false)
  const saving = useRef(false)
  const latest = useRef({ session, protect, transferring })
  useLayoutEffect(() => {
    latest.current = { session, protect, transferring }
  }, [session, protect, transferring])
  useEffect(
    () =>
      window.api.workspace.onCloseRequested(() => {
        const { session, protect, transferring } = latest.current
        if (transferring.size) return
        protect(
          session.tabs,
          (outcome) => {
            if (!outcome.open.size) return setClosing(true)
            const ids = session.tabs.map(({ id }) => id)
            setSession((current) => closeWorkbenchTabs(current, ids, outcome))
          },
          { closing: 'window' }
        )
      }),
    [setSession]
  )
  useEffect(() => {
    if (!closing || saving.current) return
    saving.current = true
    void finishSharedAttachments()
      .then(() => saveWorkbenchSession(workbenchSessionId(), getSession()))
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
