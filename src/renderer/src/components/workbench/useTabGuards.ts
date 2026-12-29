import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import type { DraftDescription, TabGuard } from './tabContext'

/** Gives a double-click time to open permanently without replacing the dirty preview. */
const previewDelayMs = 350

export interface PendingTabAction {
  guards: TabGuard[]
  /** The only draft this affects, when it can be described. */
  draft?: DraftDescription
  proceed: () => void
}

export interface TabGuards {
  /** The action waiting for the user to save or discard changes. */
  pending: PendingTabAction | null
  resolve: () => void
  registerGuard: (id: string, key: string, guard: TabGuard) => () => void
  isWaiting: () => boolean
  /** Forgets a preview that would have replaced a tab with unsaved changes. */
  cancelPreview: () => void
  /** Runs the action now, or after the user decides about unsaved changes in the tabs. */
  protect: (
    tabs: WorkbenchTab[],
    proceed: () => void,
    options?: { preview?: boolean; innerOnly?: boolean }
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
  const guardsOf = (tabs: WorkbenchTab[], innerOnly = false): TabGuard[] =>
    tabs.flatMap(({ id }) =>
      [...(guards.current.get(id) ?? [])]
        .filter(([key]) => !innerOnly || key.startsWith('inner:'))
        .map(([, guard]) => guard)
    )
  const protect: TabGuards['protect'] = (tabs, proceed, { preview, innerOnly } = {}) => {
    if (waiting.current) return
    const ask = (): void => {
      const dirty = guardsOf(tabs, innerOnly).filter(({ dirty }) => dirty)
      waiting.current = dirty.length > 0
      if (dirty.length)
        setPending({
          guards: dirty,
          draft: dirty.length === 1 ? dirty[0].describe?.() : undefined,
          proceed
        })
      else proceed()
    }
    if (!preview || !guardsOf(tabs, innerOnly).some(({ dirty }) => dirty)) return ask()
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
    isWaiting: () => waiting.current,
    cancelPreview: () => {
      if (!previewPrompt.current) return
      clearTimeout(previewPrompt.current)
      previewPrompt.current = null
      waiting.current = false
    },
    protect,
    transferError: (tabs) => guardsOf(tabs).find((guard) => guard.transferError)?.transferError
  }
}
