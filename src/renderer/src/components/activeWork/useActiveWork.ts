import { useSyncExternalStore } from 'react'
import type { ActiveWork } from '../../../../shared/activeWork'
import { snapshotStore } from '../../utils/snapshotStore'
import { useSettings } from '../workbench/useSettings'

export interface ActiveWorkState {
  work: ActiveWork[]
  /** Whether the list could not be read, so that it may miss something. */
  unavailable: boolean
}

const store = snapshotStore<ActiveWorkState>(
  { work: [], unavailable: false },
  (listener) => window.api.activeWork.onChanged((work) => listener({ work, unavailable: false })),
  async () => {
    const reply = await window.api.activeWork.request({ action: 'list' })
    return reply.ok ? { work: reply.work, unavailable: false } : { work: [], unavailable: true }
  },
  ({ work }) => ({ work, unavailable: true })
)

/** Everything Cubit is doing now, in every window. */
export function useActiveWork(): ActiveWorkState {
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
  const runs = useActiveWork().work.filter(({ usesRunPlace }) => usesRunPlace)
  return { full: runs.length >= limit, limit, runs }
}
