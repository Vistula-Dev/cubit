import { useCallback, useEffect, useRef, useState } from 'react'
import type { RepositoryState } from '../../../../shared/projects'
import { useTabActive } from '../workbench/tabContext'

/** Whether agents can start from a Project's repository, checked again when the user returns. */
export function useRepositoryState(projectId: string): {
  repository: RepositoryState | null
  refresh: () => Promise<void>
} {
  const [repository, setRepository] = useState<RepositoryState | null>(null)
  const active = useTabActive()
  const latest = useRef(0)
  const refresh = useCallback(async (): Promise<void> => {
    const request = ++latest.current
    const reply = await window.api.projects
      .request({ action: 'repositoryState', projectId })
      .catch(() => null)
    // An answer from before a commit must not replace the one from after it.
    if (reply?.ok && request === latest.current) setRepository(reply.repository)
  }, [projectId])
  useEffect(() => {
    if (!active) return
    const update = (): void => void refresh()
    update()
    window.addEventListener('focus', update)
    return () => window.removeEventListener('focus', update)
  }, [active, refresh])
  return { repository, refresh }
}
