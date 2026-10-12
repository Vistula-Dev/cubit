import { useEffect, useState } from 'react'
import type { WorkspaceToolReply, WorkspaceToolRequest } from '../../../shared/workspaceTools'
import type { WorkspaceScope } from './WorkspaceFiles'

export function useWorkspaceRead(
  { projectId, workItemId }: WorkspaceScope,
  action: 'files' | 'read' | 'pullRequest',
  path = '',
  revision = 0
): WorkspaceToolReply | null {
  const key = JSON.stringify([projectId, workItemId, action, path, revision])
  const [result, setResult] = useState<{ key: string; reply: WorkspaceToolReply } | null>(null)
  useEffect(() => {
    let current = true
    const request: WorkspaceToolRequest =
      action === 'pullRequest'
        ? { projectId, workItemId, action }
        : { projectId, workItemId, action, path }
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
