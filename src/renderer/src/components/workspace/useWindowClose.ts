import { useEffect, useRef, useState } from 'react'
import type { TabDetach } from './useTabDetach'
import type { TabGuards } from './useTabGuards'
import {
  saveWorkspaceSession,
  workspaceSessionId,
  type useWorkspaceSession
} from './useWorkspaceSession'

/** Closes the window once its unsaved changes are settled and its tabs are saved. */
export function useWindowClose({
  session,
  getSession,
  protect,
  isDetaching,
  onError
}: Pick<ReturnType<typeof useWorkspaceSession>, 'session' | 'getSession'> &
  Pick<TabGuards, 'protect'> &
  Pick<TabDetach, 'isDetaching'> & { onError: (error: string) => void }): void {
  const [closing, setClosing] = useState(false)
  const saving = useRef(false)
  useEffect(() =>
    window.api.workspace.onCloseRequested(() => {
      if (isDetaching()) return
      protect(session.tabs, () => setClosing(true))
    })
  )
  useEffect(() => {
    if (!closing || saving.current) return
    saving.current = true
    void saveWorkspaceSession(workspaceSessionId(), getSession())
      .then(() => window.api.workspace.close())
      .then((reply) => {
        if (!reply.ok) onError(reply.error)
      })
      .catch((error: unknown) =>
        onError(error instanceof Error ? error.message : 'Could not save the floating window.')
      )
      .finally(() => {
        saving.current = false
        setClosing(false)
      })
  }, [closing, getSession, onError])
}
