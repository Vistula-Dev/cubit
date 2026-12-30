import { useSyncExternalStore } from 'react'
import type { GitHubPush } from '../../../../shared/integrations/github/contracts'
import { snapshotStore } from '../../utils/snapshotStore'

const store = snapshotStore<GitHubPush[]>(
  [],
  (listener) => window.api.integrations.github.onPushesChanged(listener),
  async () => {
    const reply = await window.api.integrations.github.request({ action: 'pushes' })
    return reply.ok ? reply.pushes : []
  },
  (pushes) => pushes
)

/** The running or last push of a Work Item, which is the same in every window. */
export function useGitHubPush(workItemId: string): GitHubPush | undefined {
  return useSyncExternalStore(store.subscribe, () =>
    store.getSnapshot().find((push) => push.workItemId === workItemId)
  )
}
