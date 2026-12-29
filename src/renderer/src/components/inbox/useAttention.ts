import { useSyncExternalStore } from 'react'
import type { AttentionEntry, AttentionSnapshot } from '../../../../shared/attention'
import { snapshotStore } from '../../utils/snapshotStore'

export interface AttentionState {
  entries: AttentionEntry[]
  incomplete: boolean
  count: number
}

const initial: AttentionSnapshot = { entries: [], incomplete: false }

const store = snapshotStore<AttentionSnapshot>(
  initial,
  (listener) => window.api.attention.onChanged(listener),
  async () => {
    const reply = await window.api.attention.request({ action: 'list' })
    return { entries: reply.entries, incomplete: reply.incomplete || !reply.ok }
  },
  ({ entries }) => ({ entries, incomplete: true })
)

export function useAttention(): AttentionState {
  const { entries, incomplete } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return { entries, incomplete, count: entries.length }
}
