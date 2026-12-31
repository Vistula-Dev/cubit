import { useVisibleQuery } from '../../utils/useVisibleQuery'
import type { WorkspaceToolReply, WorkspaceToolRequest } from '../../../../shared/workspaceTools'

export type WorkspaceScope = Pick<WorkspaceToolRequest, 'projectId' | 'workItemId'>

/** Asks for something in a Workspace, and also answers when the request itself fails. */
export function requestWorkspace<Request extends WorkspaceToolRequest>(
  request: Request
): Promise<WorkspaceToolReply<Request['action']>> {
  return window.api.workspaceTools
    .request(request)
    .catch(() => ({ ok: false, error: 'Could not load workspace content.' }))
}

/**
 * Reads from a Workspace, again whenever the request or revision changes. Returns null until the
 * reply to the current request.
 */
export function useWorkspaceQuery<Request extends WorkspaceToolRequest>(
  request: Request,
  revision = 0
): WorkspaceToolReply<Request['action']> | null {
  return useVisibleQuery<WorkspaceToolReply<Request['action']>>(
    JSON.stringify([request, revision]),
    () => requestWorkspace(request),
    true
  )
}
