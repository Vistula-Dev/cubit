import { useRef, useState } from 'react'
import { pruneWorkspace, type WorkspaceSession } from '../../models/workspaceTabs'
import type { TabGuards } from './useTabGuards'
import { saveWorkspaceSession, type useWorkspaceSession } from './useWorkspaceSession'

export interface TabDetach {
  detach: (ids: string[], copy?: boolean, position?: { x: number; y: number }) => void
  transferring: boolean
  isDetaching: () => boolean
}

/** Moves or copies tabs into a floating window. */
export function useTabDetach({
  getSession,
  setSession,
  guards,
  onError
}: Pick<ReturnType<typeof useWorkspaceSession>, 'getSession' | 'setSession'> & {
  guards: TabGuards
  onError: (error: string | null) => void
}): TabDetach {
  const detaching = useRef(false)
  const [transferring, setTransferring] = useState(false)
  const detach: TabDetach['detach'] = (ids, copy = false, position) => {
    if (detaching.current || guards.isWaiting()) return
    const source = getSession().tabs.filter((tab) => ids.includes(tab.id))
    if (!source.length) return
    const transferError = guards.transferError(source)
    if (transferError) return onError(transferError)
    detaching.current = true
    setTransferring(true)
    onError(null)
    const windowId = crypto.randomUUID()
    const groupId = crypto.randomUUID()
    const tabs = source.map((tab) => ({
      ...tab,
      id: copy ? crypto.randomUUID() : tab.id,
      groupId,
      temporary: false
    }))
    const detached: WorkspaceSession = {
      tabs,
      layout: { kind: 'group', id: groupId, activeId: tabs[0].id },
      activeGroupId: groupId
    }
    void saveWorkspaceSession(windowId, detached)
      .then(() =>
        window.api.workspace.open({
          id: windowId,
          ...(position
            ? {
                bounds: {
                  x: Math.round(position.x),
                  y: Math.round(position.y),
                  width: 900,
                  height: 670
                }
              }
            : {})
        })
      )
      .then((reply) => {
        if (!reply.ok) onError(reply.error)
        else if (!copy)
          setSession((current) =>
            pruneWorkspace({
              ...current,
              tabs: current.tabs.filter((tab) => !ids.includes(tab.id))
            })
          )
      })
      .catch((error: unknown) =>
        onError(error instanceof Error ? error.message : 'Could not open a floating window.')
      )
      .finally(() => {
        detaching.current = false
        setTransferring(false)
      })
  }
  return { detach, transferring, isDetaching: () => detaching.current }
}
