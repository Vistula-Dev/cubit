import { useEffect, useState } from 'react'
import type { WorkspaceToolReply, WorkspaceToolRequest } from '../../../../shared/workspaceTools'

export interface WorkspaceScope {
  projectId: string
  workItemId: string | null
}

export function useWorkspaceRead(
  { projectId, workItemId }: WorkspaceScope,
  action: 'files' | 'read',
  path = '',
  revision = 0
): WorkspaceToolReply | null {
  const key = JSON.stringify([projectId, workItemId, action, path, revision])
  const [result, setResult] = useState<{ key: string; reply: WorkspaceToolReply } | null>(null)
  useEffect(() => {
    let current = true
    const request: WorkspaceToolRequest = { projectId, workItemId, action, path }
    void window.api.workspaceTools
      .request(request)
      .then((result) => {
        if (current) setResult({ key, reply: result })
      })
      .catch(() => {
        if (current)
          setResult({ key, reply: { ok: false, error: 'Could not load workspace content.' } })
      })
    return () => {
      current = false
    }
  }, [projectId, workItemId, action, path, revision, key])
  return result?.key === key ? result.reply : null
}
