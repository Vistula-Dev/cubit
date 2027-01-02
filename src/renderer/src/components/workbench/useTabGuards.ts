import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import {
  closeEverything,
  collectCloseDrafts,
  savesLocally,
  saveLocalDrafts,
  type CloseDraft,
  type CloseOutcome,
  type GuardedTab
} from './closeDrafts'
import type { DraftDescription, TabGuard } from './tabContext'

/** Gives a double-click time to open permanently without replacing the dirty preview. */
const previewDelayMs = 350

/** A close that asks about each draft separately. */
export interface PendingClose {
  tabCount: number
  closesWindow: boolean
  drafts: CloseDraft[]
}

export interface PendingTabAction {
  guards: TabGuard[]
  /** The only draft this affects, when it edits a local record. */
  draft?: DraftDescription
  close?: PendingClose
  proceed: (outcome?: CloseOutcome) => void
}

interface ProtectOptions {
  preview?: boolean
  innerOnly?: boolean
  /** What closes. Several tabs or a window always ask about each draft separately. */
  closing?: 'tab' | 'tabs' | 'window'
}

export interface TabGuards {
  /** The action waiting for the user to save or discard changes. */
  pending: PendingTabAction | null
  resolve: () => void
  registerGuard: (id: string, key: string, guard: TabGuard) => () => void
  saveAll: (tabs: WorkbenchTab[]) => Promise<string | null>
  isWaiting: () => boolean
  /** Forgets a preview that would have replaced a tab with unsaved changes. */
  cancelPreview: () => void
  /** Runs the action now, or after the user decides about unsaved changes in the tabs. */
  protect: (
    tabs: WorkbenchTab[],
    proceed: (outcome: CloseOutcome) => void,
    options?: ProtectOptions
  ) => void
  transferError: (tabs: WorkbenchTab[]) => string | undefined
}

/** Tracks which open tabs hold unsaved changes. */
export function useTabGuards(): TabGuards {
  const guards = useRef(new Map<string, Map<string, TabGuard>>())
  const [pending, setPending] = useState<PendingTabAction | null>(null)
  const waiting = useRef(false)
  const previewPrompt = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (previewPrompt.current) clearTimeout(previewPrompt.current)
    },
    []
  )
  const registerGuard = useCallback((id: string, key: string, guard: TabGuard): (() => void) => {
    const entries = guards.current.get(id) ?? new Map<string, TabGuard>()
    guards.current.set(id, entries)
    entries.set(key, guard)
    return () => {
      entries.delete(key)
      if (!entries.size) guards.current.delete(id)
    }
  }, [])
  const guardsOf = (tabs: WorkbenchTab[], innerOnly = false): GuardedTab[] =>
    tabs.flatMap(({ id }) =>
      [...(guards.current.get(id) ?? [])]
        .filter(([key]) => !innerOnly || key.startsWith('inner:'))
        .map(([key, guard]) => ({ tabId: id, key, guard }))
    )
  const protect: TabGuards['protect'] = (tabs, action, options = {}) => {
    const { preview, innerOnly, closing } = options
    const proceed = (outcome = closeEverything): void => action(outcome)
    if (waiting.current) return
    const ask = (): void => {
      const dirty = guardsOf(tabs, innerOnly).filter(({ guard }) => guard.dirty)
      waiting.current = dirty.length > 0
      if (!dirty.length) return proceed()
      const guards = dirty.map(({ guard }) => guard)
      const drafts = closing ? collectCloseDrafts(dirty) : []
      setPending({
        guards,
        draft: guards.length === 1 && savesLocally(guards[0]) ? guards[0].describe() : undefined,
        close:
          drafts.length > 1 || (closing && closing !== 'tab')
            ? { tabCount: tabs.length, closesWindow: closing === 'window', drafts }
            : undefined,
        proceed
      })
    }
    if (!preview || !guardsOf(tabs, innerOnly).some(({ guard }) => guard.dirty)) return ask()
    waiting.current = true
    previewPrompt.current = setTimeout(() => {
      previewPrompt.current = null
      ask()
    }, previewDelayMs)
  }
  return {
    pending,
    resolve: () => {
      waiting.current = false
      setPending(null)
    },
    registerGuard,
    saveAll: async (tabs) => {
      if (waiting.current) return null
      waiting.current = true
      try {
        return await saveLocalDrafts(
          collectCloseDrafts(guardsOf(tabs).filter(({ guard }) => guard.dirty))
        )
      } finally {
        waiting.current = false
      }
    },
    isWaiting: () => waiting.current,
    cancelPreview: () => {
      if (!previewPrompt.current) return
      clearTimeout(previewPrompt.current)
      previewPrompt.current = null
      waiting.current = false
    },
    protect,
    transferError: (tabs) =>
      guardsOf(tabs).find(({ guard }) => guard.transferError)?.guard.transferError
  }
}
