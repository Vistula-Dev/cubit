import { useSyncExternalStore } from 'react'
import type { ActiveWork } from '../../../../shared/activeWork'
import { snapshotStore } from '../../utils/snapshotStore'
import { useSettings } from '../workbench/useSettings'

const store = snapshotStore<ActiveWork[]>(
  [],
  (listener) => window.api.activeWork.onChanged(listener),
  async () => {
    const reply = await window.api.activeWork.request({ action: 'list' })
    return reply.ok ? reply.work : []
  },
  (work) => work
)

/** Everything Cubit is doing now, in every window. */
export function useActiveWork(): ActiveWork[] {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export interface RunCapacity {
  /** Whether another Run would be refused now. */
  full: boolean
  limit: number
  /** The Runs that hold the places. */
  runs: ActiveWork[]
}

export function useRunCapacity(): RunCapacity {
  const limit = useSettings().reply.settings['agents.maxConcurrentRuns']
  const runs = useActiveWork().filter(({ usesRunPlace }) => usesRunPlace)
  return { full: runs.length >= limit, limit, runs }
}
