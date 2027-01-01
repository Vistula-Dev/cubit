import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkbenchTab } from '../../models/workbenchTabs'
import {
  closeEverything,
  collectCloseDrafts,
  savesLocally,
  type CloseDraft,
  type CloseOutcome,
  type GuardedTab,
  type KeptTab
} from './closeDrafts'
import type { DraftDescription, TabGuard } from './tabContext'

/** Gives a double-click time to open permanently without replacing the dirty preview. */
const previewDelayMs = 350

/** A close that asks about each draft separately. */
export interface PendingClose {
  tabCount: number
  closesWindow: boolean
  drafts: CloseDraft[]
  /** Drafts that are kept without a question. */
  kept: CloseDraft[]
}

export interface PendingTabAction {
  guards: TabGuard[]
  /** The only draft this affects, when it edits a local record. */
  draft?: DraftDescription
  close?: PendingClose
  /** Why a draft that is kept without a question could not be stored. */
  error?: string
  /** Keeps what needs no question, then runs the action. Returns why it could not. */
  proceed: (outcome?: CloseOutcome) => Promise<string | null>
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

function keepsItself({ guard }: GuardedTab): boolean {
  return !!guard.unkept && !guard.unkept.getSnapshot().length
}

/** Tracks which open tabs hold unsaved changes. `keepViews` stores views before they close. */
export function useTabGuards(keepViews: (tabs: KeptTab[]) => Promise<string | null>): TabGuards {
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
    if (waiting.current) return
    const findDirty = (): GuardedTab[] =>
      guardsOf(tabs, innerOnly).filter(({ guard }) => guard.dirty)
    const proceed = async (outcome = closeEverything): Promise<string | null> => {
      // Joining the views of a tab leaves no closed view that could be stored.
      const unstored = innerOnly
        ? []
        : findDirty().filter(
            ({ tabId, guard }) =>
              guard.unkept && !outcome.open.has(tabId) && !outcome.kept.has(tabId)
          )
      for (const { guard } of unstored) {
        const issue = await guard.keep?.()
        if (issue) return issue
      }
      const ids = [...new Set(unstored.map(({ tabId }) => tabId))]
      const error = ids.length ? await keepViews(ids.map((tabId) => ({ tabId, title: '' }))) : null
      if (error) return error
      action({ ...outcome, kept: new Set([...outcome.kept, ...ids]) })
      return null
    }
    const resolve = (): void => {
      waiting.current = false
      setPending(null)
    }
    const ask = (): void => {
      const dirty = findDirty()
      waiting.current = dirty.length > 0
      if (!dirty.length) return action(closeEverything)
      const kept = innerOnly ? [] : dirty.filter(keepsItself)
      const asked = dirty.filter((entry) => !kept.includes(entry))
      if (!asked.length)
        return void proceed()
          .catch(() => 'The draft could not be stored. Keep its tab open and retry.')
          .then((error) => {
            if (error) setPending({ guards: kept.map(({ guard }) => guard), error, proceed })
            else resolve()
          })
      const guards = asked.map(({ guard }) => guard)
      const drafts = closing ? collectCloseDrafts(asked) : []
      setPending({
        guards,
        draft: guards.length === 1 && savesLocally(guards[0]) ? guards[0].describe() : undefined,
        close:
          drafts.length > 1 || (closing && closing !== 'tab')
            ? {
                tabCount: tabs.length,
                closesWindow: closing === 'window',
                drafts,
                kept: collectCloseDrafts(kept)
              }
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
