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
  /** Whether every draft is kept without a question once all of its parts are stored. */
  keeps: boolean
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
  /** Whether the tab holds unsaved changes, including files and messages on their way. */
  isDirty: (tab: WorkbenchTab) => boolean
  transferError: (tabs: WorkbenchTab[]) => string | undefined
}

function guardId({ tabId, key }: GuardedTab): string {
  return `${tabId}:${key}`
}

/** Stores views before they close, and deletes them again if they stay open after all. */
export interface ViewKeeper {
  keep: (tabs: KeptTab[]) => Promise<string | null>
  forget: (tabIds: string[]) => Promise<void>
}

/** Tracks which open tabs hold unsaved changes. */
export function useTabGuards(views: ViewKeeper): TabGuards {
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
  const resolve = (): void => {
    waiting.current = false
    setPending(null)
  }
  const protect: TabGuards['protect'] = (tabs, action, options = {}) => {
    const { preview, innerOnly, closing } = options
    if (waiting.current) return
    // Joining the views of a tab leaves no closed view that could be kept.
    const canKeep = (entry: GuardedTab): boolean => !innerOnly && !!entry.guard.unkept
    const isKept = (entry: GuardedTab): boolean =>
      canKeep(entry) && !entry.guard.unkept?.getSnapshot().length
    const findDirty = (): GuardedTab[] =>
      guardsOf(tabs, innerOnly).filter(({ guard }) => guard.dirty)
    const answered = new Set<string>()
    const keep = async ({ open, kept }: CloseOutcome): Promise<string | null> => {
      const remaining = findDirty().filter((entry) => canKeep(entry) && !open.has(entry.tabId))
      for (const { guard } of remaining) {
        const issue = await guard.keep?.()
        if (issue) return issue
      }
      const ids = [...new Set(remaining.map(({ tabId }) => tabId))].filter((id) => !kept.has(id))
      const error = ids.length ? await views.keep(ids.map((tabId) => ({ tabId, title: '' }))) : null
      if (error) return error
      // The composer stays usable while its view is stored, so a message can be sent meanwhile.
      const changed = findDirty().some(
        (entry) => !open.has(entry.tabId) && !answered.has(guardId(entry)) && !isKept(entry)
      )
      if (changed) {
        await views.forget(ids)
        return 'The message changed while it was being stored. Try again.'
      }
      action({ open, kept: new Set([...kept, ...ids]) })
      return null
    }
    const proceed = (outcome = closeEverything): Promise<string | null> =>
      keep(outcome).catch(() => 'The draft could not be stored. Keep its tab open and retry.')
    const ask = (): void => {
      const dirty = findDirty()
      waiting.current = dirty.length > 0
      if (!dirty.length) return action(closeEverything)
      const asked = dirty.filter((entry) => !isKept(entry))
      if (!asked.length)
        return void proceed().then((error) => {
          if (!error) return resolve()
          if (!findDirty().every(isKept)) return ask()
          setPending({ guards: dirty.map(({ guard }) => guard), keeps: true, error, proceed })
        })
      for (const entry of asked) if (!canKeep(entry)) answered.add(guardId(entry))
      const guards = asked.map(({ guard }) => guard)
      const drafts = closing ? collectCloseDrafts(asked) : []
      const separate = drafts.length > 1 || (closing && closing !== 'tab')
      setPending({
        guards,
        draft: guards.length === 1 && savesLocally(guards[0]) ? guards[0].describe() : undefined,
        keeps: !separate && asked.every(canKeep),
        close: separate
          ? {
              tabCount: tabs.length,
              closesWindow: closing === 'window',
              drafts,
              kept: collectCloseDrafts(dirty.filter(isKept))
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
    resolve,
    registerGuard,
    isWaiting: () => waiting.current,
    cancelPreview: () => {
      if (!previewPrompt.current) return
      clearTimeout(previewPrompt.current)
      previewPrompt.current = null
      waiting.current = false
    },
    protect,
    isDirty: (tab) => guardsOf([tab]).some(({ guard }) => guard.dirty),
    transferError: (tabs) =>
      guardsOf(tabs).find(({ guard }) => guard.transferError)?.guard.transferError
  }
}
