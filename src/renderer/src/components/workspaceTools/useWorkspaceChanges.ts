import { useContext, useRef, useState } from 'react'
import type { DiffScope, WorkspaceFileChange } from '../../../../shared/workspaceTools'
import { useVisibleQuery } from '../../utils/useVisibleQuery'
import { SupportingPanelVisible } from '../workbench/supportingPanelContext'
import { requestWorkspace, type WorkspaceScope } from './useWorkspaceQuery'

interface ChangesCheck {
  /** Null if no check has succeeded yet. */
  files: WorkspaceFileChange[] | null
  /** Why the last check failed. */
  failure: { error: string; filesReadAt: string | null } | null
}

/** Checks the changed files of a scope while they are visible, and keeps the last list on failure. */
export function useWorkspaceChanges(
  scope: WorkspaceScope,
  diffScope: DiffScope
): { check: ChangesCheck | null; retrying: boolean; retry: () => void } {
  const visible = useContext(SupportingPanelVisible)
  const key = JSON.stringify([scope.projectId, scope.workItemId, diffScope])
  const [retries, setRetries] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const answeredRetries = useRef(0)
  // The last list of each scope. The time of a check stays out of the state, which would otherwise
  // change with every check.
  const last = useRef(new Map<string, { files: WorkspaceFileChange[]; readAt: string }>())

  const read = async (): Promise<ChangesCheck> => {
    const retry = answeredRetries.current !== retries
    answeredRetries.current = retries
    const reply = await requestWorkspace({ ...scope, action: 'changes', scope: diffScope, retry })
    if (retry) setRetrying(false)
    if (reply.ok) {
      last.current.set(key, { files: reply.files, readAt: reply.readAt })
      return { files: reply.files, failure: null }
    }
    const kept = last.current.get(key)
    return {
      files: kept?.files ?? null,
      failure: { error: reply.error, filesReadAt: kept?.readAt ?? null }
    }
  }
  const check = useVisibleQuery(key, read, visible, 3000, retries)
  return {
    check,
    retrying,
    retry: () => {
      setRetrying(true)
      setRetries((value) => value + 1)
    }
  }
}
