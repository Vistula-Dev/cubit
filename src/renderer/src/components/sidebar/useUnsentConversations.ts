import { useMemo, useSyncExternalStore } from 'react'
import { snapshotStore } from '../../utils/snapshotStore'
import { unsentInKeptViews, unsentInWindows } from './sidebarState'

// Each store holds only IDs, so the sidebar redraws when a mark changes and not while typing.
const openViews = snapshotStore<string[]>(
  [],
  (update) => window.api.workspace.onWindowsChanged((windows) => update(unsentInWindows(windows))),
  async () => unsentInWindows((await window.api.workspace.list()).windows),
  (ids) => ids
)

const keptViews = snapshotStore<string[]>(
  [],
  (update) => window.api.drafts.onChanged(({ drafts }) => update(unsentInKeptViews(drafts))),
  async () => {
    const reply = await window.api.drafts.request({ action: 'list' })
    return reply.ok ? unsentInKeptViews(reply.drafts) : []
  },
  (ids) => ids
)

/** The Conversations that hold a message that was not sent, in any window or in a closed view. */
export function useUnsentConversations(): ReadonlySet<string> {
  const open = useSyncExternalStore(openViews.subscribe, openViews.getSnapshot)
  const kept = useSyncExternalStore(keptViews.subscribe, keptViews.getSnapshot)
  return useMemo(() => new Set([...open, ...kept]), [open, kept])
}
