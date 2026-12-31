import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import { useOnScreen } from '../../utils/useOnScreen'
import { useCallback, useSyncExternalStore } from 'react'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'

export interface GitHubWorkItemScope {
  projectId: string
  workItemId: string
}

interface GitHubWorkItemState {
  ref: ReturnType<typeof useOnScreen>['ref']
  reply: GitHubReply<'syncWorkItem'> | null
  refresh: () => Promise<void>
  branch: ReturnType<typeof useGitHubBranchPublication>
}

type Reply = GitHubReply<'syncWorkItem'>
interface PullRequestResource {
  subscribe: (listener: () => void) => () => void
  snapshot: () => Reply | null
  refresh: () => Promise<void>
}
const resources = new Map<string, PullRequestResource>()

function pullRequest(projectId: string, workItemId: string): PullRequestResource {
  const key = projectId + ':' + workItemId
  const existing = resources.get(key)
  if (existing) return existing
  const listeners = new Set<() => void>()
  let reply: Reply | null = null
  let sequence = 0
  let stop: () => void
  const refresh = async (): Promise<void> => {
    const current = ++sequence
    const response = await window.api.integrations.github
      .request({ action: 'syncWorkItem', projectId, workItemId })
      .catch((): Reply => ({ ok: false, error: unavailableMessage }))
    if (current !== sequence) return
    reply =
      response.ok || response.pullRequest
        ? response
        : { ...response, pullRequest: reply?.pullRequest ?? null }
    for (const listener of listeners) listener()
  }
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    if (listeners.size === 1) {
      void refresh()
      const timer = setInterval(() => {
        if (document.visibilityState === 'visible') void refresh()
      }, 60000)
      window.addEventListener('focus', refresh)
      const unsubscribe = window.api.integrations.github.onChanged(refresh)
      stop = () => {
        clearInterval(timer)
        window.removeEventListener('focus', refresh)
        unsubscribe()
      }
    }
    return () => {
      listeners.delete(listener)
      if (!listeners.size) stop()
    }
  }
  const resource = { subscribe, snapshot: () => reply, refresh }
  resources.set(key, resource)
  return resource
}

/** Follows the pull request and branch of a Work Item while the section with `ref` is visible. */
export function useGitHubWorkItem({
  projectId,
  workItemId
}: GitHubWorkItemScope): GitHubWorkItemState {
  const { ref, onScreen } = useOnScreen()
  const current = pullRequest(projectId, workItemId)
  const subscribe = useCallback(
    (listener: () => void) => (onScreen ? current.subscribe(listener) : () => {}),
    [current, onScreen]
  )
  const reply = useSyncExternalStore(subscribe, current.snapshot)
  const refresh = current.refresh
  const branch = useGitHubBranchPublication(projectId, workItemId, onScreen)
  return { ref, reply, refresh, branch }
}
