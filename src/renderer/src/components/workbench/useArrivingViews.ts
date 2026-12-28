import { useEffect, useState } from 'react'
import { restoreWorkbench } from '../../models/workbenchTabs'
import { workbenchSessionId, type useWorkbenchSession } from './useWorkbenchSession'

/** Receives views that another window transfers here, and confirms each version once it shows. */
export function useArrivingViews(
  ready: boolean,
  {
    getSession,
    setSession
  }: Pick<ReturnType<typeof useWorkbenchSession>, 'getSession' | 'setSession'>
): number {
  const [revision, setRevision] = useState(0)
  useEffect(
    () =>
      window.api.workspace.onViewsUpdated(({ revision, views }) => {
        setSession((current) => {
          const updated = restoreWorkbench({ tabs: views, layout: current.layout }).tabs
          const others = current.tabs.filter((tab) => !updated.some(({ id }) => id === tab.id))
          return { ...current, tabs: [...others, ...updated] }
        })
        setRevision(revision)
      }),
    [setSession]
  )
  useEffect(() => {
    if (!ready || workbenchSessionId() === 'current') return
    const views = getSession().tabs.map(({ id }) => id)
    // Without an answer, the original window gives up and keeps its views.
    void window.api.workspace.confirmViews({ revision, views }).catch(() => undefined)
  }, [ready, revision, getSession])
  return revision
}
