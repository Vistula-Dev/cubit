import { useCallback, useEffect, useRef, useState } from 'react'
import {
  closeTab,
  contentKey,
  activeTabId,
  focusTab,
  openTab,
  selectAdjacentTab,
  type TabContent,
  type WorkspaceTab,
  type WorkspaceSession
} from '../models/workspaceTabs'
import type { SplitSide } from '../models/workspaceTabs'
import { dropWorkspaceTab, type WorkspaceDrag } from '../models/workspaceDrag'
import { useWorkspaceSession } from '../utils/useWorkspaceSession'
import type { TabGuard } from './tabContext'

export interface PendingTabAction {
  guards: TabGuard[]
  proceed: () => void
}

export interface WorkspaceTabs {
  session: WorkspaceSession
  setSession: React.Dispatch<React.SetStateAction<WorkspaceSession>>
  loaded: boolean
  error: string | null
  open: (content: TabContent, permanent?: boolean, sourceId?: string) => void
  close: (id: string) => void
  focus: (id: string) => void
  drop: (
    drag: WorkspaceDrag,
    groupId: string,
    beforeId?: string,
    side?: SplitSide,
    copy?: boolean
  ) => void
  promote: (id: string) => void
  adoptConversation: (id: string, entityId: string, projectId: string) => void
  pending: PendingTabAction | null
  resolve: () => void
  registerGuard: (id: string, key: string, guard: TabGuard) => () => void
}

export function useWorkspaceTabs(): WorkspaceTabs {
  const storage = useWorkspaceSession()
  const { session, setSession } = storage
  const guards = useRef(new Map<string, Map<string, TabGuard>>())
  const [pending, setPending] = useState<PendingTabAction | null>(null)
  const pendingRef = useRef(false)
  const previewPrompt = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (previewPrompt.current) clearTimeout(previewPrompt.current)
    },
    []
  )
  const registerGuard = useCallback((id: string, key: string, guard: TabGuard): (() => void) => {
    let entries = guards.current.get(id)
    if (!entries) {
      entries = new Map()
      guards.current.set(id, entries)
    }
    entries.set(key, guard)
    return () => {
      entries.delete(key)
      if (!entries.size) guards.current.delete(id)
    }
  }, [])
  const protect = (tab: WorkspaceTab | undefined, proceed: () => void, preview = false): void => {
    if (pendingRef.current) return
    const dirty = tab
      ? [...(guards.current.get(tab.id)?.values() ?? [])].filter(({ dirty }) => dirty)
      : []
    if (!dirty.length) {
      proceed()
      return
    }
    pendingRef.current = true
    if (preview) {
      // Give a double-click time to open permanently without replacing the dirty preview.
      previewPrompt.current = setTimeout(() => {
        previewPrompt.current = null
        const current = [...(guards.current.get(tab!.id)?.values() ?? [])].filter(
          ({ dirty }) => dirty
        )
        if (!current.length) {
          pendingRef.current = false
          proceed()
          return
        }
        setPending({ guards: current, proceed })
      }, 350)
    } else setPending({ guards: dirty, proceed })
  }
  const open = (content: TabContent, permanent = false, sourceId?: string): void => {
    if (permanent && previewPrompt.current) {
      clearTimeout(previewPrompt.current)
      previewPrompt.current = null
      pendingRef.current = false
    }
    const existing = session.tabs.find((tab) => contentKey(tab.content) === contentKey(content))
    const replaced =
      !permanent && !existing
        ? session.tabs.find((tab) => tab.temporary && tab.id !== sourceId)
        : undefined
    protect(
      replaced,
      () =>
        setSession((current) =>
          openTab(current, content, permanent, crypto.randomUUID(), sourceId)
        ),
      true
    )
  }
  const close = (id: string): void => {
    protect(
      session.tabs.find((tab) => tab.id === id),
      () => setSession((current) => closeTab(current, id))
    )
  }
  const focus = (id: string): void => setSession((current) => focusTab(current, id))
  const drop = (
    drag: WorkspaceDrag,
    groupId: string,
    beforeId?: string,
    side?: SplitSide,
    copy = false
  ): void => {
    if (pendingRef.current) return
    setSession((current) => dropWorkspaceTab(current, drag, groupId, beforeId, side, copy))
  }
  const promote = (id: string): void =>
    setSession((current) => ({
      ...current,
      tabs: current.tabs.map((tab) => (tab.id === id ? { ...tab, temporary: false } : tab))
    }))
  const adoptConversation = useCallback(
    (id: string, entityId: string, projectId: string): void => {
      setSession((current) => {
        return {
          ...current,
          tabs: current.tabs.map((tab) =>
            tab.id === id
              ? {
                  ...tab,
                  temporary: false,
                  content: { kind: 'conversation', entityId, projectId }
                }
              : tab
          )
        }
      })
    },
    [setSession]
  )
  const resolve = (): void => {
    pendingRef.current = false
    setPending(null)
  }
  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if (pendingRef.current || document.querySelector('[role="dialog"]')) return
      if (
        event.key === 'F4' &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        activeTabId(session)
      ) {
        event.preventDefault()
        close(activeTabId(session)!)
      } else if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        ['ArrowLeft', 'ArrowRight'].includes(event.key)
      ) {
        event.preventDefault()
        setSession((current) => selectAdjacentTab(current, event.key === 'ArrowRight' ? 1 : -1))
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  })
  return {
    ...storage,
    open,
    close,
    focus,
    drop,
    promote,
    adoptConversation,
    pending,
    resolve,
    registerGuard
  }
}
