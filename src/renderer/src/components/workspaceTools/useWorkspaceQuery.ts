import { useVisibleQuery } from '../../utils/useVisibleQuery'
import type { WorkspaceToolReply, WorkspaceToolRequest } from '../../../../shared/workspaceTools'

export type WorkspaceScope = Pick<WorkspaceToolRequest, 'projectId' | 'workItemId'>

/**
 * Reads from a Workspace, again whenever the request or revision changes. With an interval it also
 * reads again while the window is visible. Returns null until the reply to the current request.
 */
export function useWorkspaceQuery<Request extends WorkspaceToolRequest>(
  request: Request,
  revision = 0,
  intervalMs?: number,
  enabled = true
): WorkspaceToolReply<Request['action']> | null {
  type Reply = WorkspaceToolReply<Request['action']>
  const key = JSON.stringify([request, revision])
  return useVisibleQuery<Reply>(
    key,
    () =>
      window.api.workspaceTools
        .request(request)
        .catch(() => ({ ok: false, error: 'Could not load workspace content.' })),
    enabled,
    intervalMs
  )
}
