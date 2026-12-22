import { useEffect, useEffectEvent, useState } from 'react'
import type { WorkspaceToolReply, WorkspaceToolRequest } from '../../../../shared/workspaceTools'

export type WorkspaceScope = Pick<WorkspaceToolRequest, 'projectId' | 'workItemId'>

/**
 * Reads from a Workspace, again whenever the request or revision changes. With an interval it also
 * reads again while the window is visible. Returns null until the reply to the current request.
 */
export function useWorkspaceQuery<Request extends WorkspaceToolRequest>(
  request: Request,
  revision = 0,
  intervalMs?: number
): WorkspaceToolReply<Request['action']> | null {
  type Reply = WorkspaceToolReply<Request['action']>
  const key = JSON.stringify([request, revision])
  const [result, setResult] = useState<{ key: string; reply: Reply } | null>(null)
  const read = useEffectEvent((): Promise<Reply> =>
    window.api.workspaceTools
      .request(request)
      .catch(() => ({ ok: false, error: 'Could not load workspace content.' }))
  )
  useEffect(() => {
    let current = true
    let pending = false
    const refresh = async (): Promise<void> => {
      if (pending) return
      pending = true
      const reply = await read()
      pending = false
      if (current) setResult({ key, reply })
    }
    void refresh()
    const timer =
      intervalMs &&
      window.setInterval(() => {
        if (!document.hidden) void refresh()
      }, intervalMs)
    return () => {
      current = false
      if (timer) window.clearInterval(timer)
    }
  }, [key, intervalMs])
  return result?.key === key ? result.reply : null
}
