import { useEffect, useRef, useState } from 'react'
import {
  focusTab,
  pruneWorkbench,
  restoreWorkbench,
  unlockedGroup
} from '../../models/workbenchTabs'
import type { useWorkbenchSession } from './useWorkbenchSession'

/** Receives views that another window transfers here, and confirms each version once it shows. */
export function useArrivingViews(
  ready: boolean,
  {
    session,
    getSession,
    setSession
  }: Pick<ReturnType<typeof useWorkbenchSession>, 'session' | 'getSession' | 'setSession'>
): number {
  const [revision, setRevision] = useState(0)
  const confirmations = useRef(new Map<string, number>())
  useEffect(() => {
    if (!ready) return
    const unsubscribe = window.api.workspace.onViewsUpdated(
      ({ revision, views, activeId, transferId, discard }) => {
        const ids = new Set(views.map((view) => view.id))
        setSession((current) => {
          const others = current.tabs.filter((tab) => !ids.has(tab.id))
          if (discard) return pruneWorkbench({ ...current, tabs: others })
          const updated = restoreWorkbench({ tabs: views, layout: current.layout }).tabs
          if (!activeId) return { ...current, tabs: [...others, ...updated] }
          const existing = current.tabs.find((tab) => ids.has(tab.id))
          const { layout, groupId } = existing
            ? { layout: current.layout, groupId: existing.groupId }
            : unlockedGroup(current, activeId)
          const tabs = [...others, ...updated.map((tab) => ({ ...tab, groupId }))]
          return focusTab({ ...current, layout, tabs }, activeId)
        })
        if (discard) return
        if (transferId) confirmations.current.set(transferId, revision)
        else setRevision(revision)
      }
    )
    return unsubscribe
  }, [ready, setSession])
  // A single render can show returns from several floating windows.
  useEffect(() => {
    for (const [transferId, revision] of confirmations.current) {
      void window.api.workspace
        .confirmViews({ transferId, revision, views: session.tabs.map((tab) => tab.id) })
        .catch(() => undefined)
    }
    confirmations.current.clear()
  }, [session])
  useEffect(() => {
    if (!ready) return
    const views = getSession().tabs.map(({ id }) => id)
    void window.api.workspace.confirmViews({ revision, views }).catch(() => undefined)
  }, [ready, revision, getSession])
  return revision
}
