import { useCallback, useSyncExternalStore } from 'react'
import { GitHubBranchPublicationResource } from './GitHubBranchPublicationResource'

const resources = new Map<string, GitHubBranchPublicationResource>()

function resource(projectId: string, workItemId: string): GitHubBranchPublicationResource {
  const key = `${projectId}:${workItemId}`
  let current = resources.get(key)
  if (!current) {
    current = new GitHubBranchPublicationResource(projectId, workItemId)
    resources.set(key, current)
  }
  return current
}

export function refreshGitHubBranchPublication(
  projectId: string,
  workItemId: string
): Promise<void> {
  return resource(projectId, workItemId).refresh()
}

export function useGitHubBranchPublication(
  projectId: string,
  workItemId: string,
  visible: boolean
): {
  snapshot: ReturnType<GitHubBranchPublicationResource['getSnapshot']>
  refresh: () => Promise<void>
  publish: () => Promise<void>
} {
  const current = resource(projectId, workItemId)
  const subscribe = useCallback(
    (listener: () => void) => (visible ? current.subscribe(listener) : () => {}),
    [current, visible]
  )
  const snapshot = useSyncExternalStore(subscribe, current.getSnapshot)
  return { snapshot, refresh: current.refresh, publish: current.publish }
}
