import type { WorkspaceSessionStore } from '../models/WorkspaceSessionStore'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  contentKey,
  activeTabId,
  openTab,
  selectAdjacentTab,
  moveTab,
  workspaceGroups,
  pruneWorkspace,
  type TabContent,
  type WorkspaceTab,
  type WorkspaceSession
} from '../models/workspaceTabs'
import type { SplitSide } from '../models/workspaceTabs'
import { dropWorkspaceTab, type WorkspaceDrag } from '../models/workspaceDrag'
import {
  useWorkspaceSession,
  saveWorkspaceSession,
  workspaceSessionId
} from '../utils/useWorkspaceSession'
import type { TabGuard } from './tabContext'
import {
  applyPreset,
  adjacentGroup,
  closeCandidates,
  closeWorkspaceTabs,
  pinTab,
  reopenTab,
  selectTab,
  toggleGroupLock,
  type TabCloseScope,
  type WorkspacePreset
} from '../models/workspaceActions'

export interface PendingTabAction {
  guards: TabGuard[]
  proceed: () => void
}

const arrowSides: Record<string, SplitSide | undefined> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'top',
  ArrowDown: 'bottom'
}

export interface WorkspaceTabs {
  session: WorkspaceSession
  getSession: WorkspaceSessionStore['getSession']
  getDraft: WorkspaceSessionStore['getDraft']
  setDraft: WorkspaceSessionStore['setDraft']
  setSession: React.Dispatch<React.SetStateAction<WorkspaceSession>>
  loaded: boolean
  error: string | null
  open: (content: TabContent, permanent?: boolean, sourceId?: string) => void
  close: (id: string, scope?: TabCloseScope) => void
  focus: (id: string, mode?: 'single' | 'toggle' | 'range') => void
  adjacent: (step: number) => void
  focusGroup: (side: SplitSide) => void
  focusView: (id: string, inner: boolean) => void
  pin: (id: string) => void
  reopen: () => void
  preset: (preset: WorkspacePreset) => void
  lock: (id: string) => void
  maximize: (id: string) => void
  splitInside: (id: string, direction?: 'horizontal' | 'vertical') => void
  detach: (ids: string[], copy?: boolean, position?: { x: number; y: number }) => void
  transferring: boolean
  drop: (
    drag: WorkspaceDrag,
    groupId: string,
    beforeId?: string,
    side?: SplitSide,
    copy?: boolean
  ) => void
  promote: (id: string) => void
  adoptConversation: (id: string, entityId: string, projectId: string | null) => void
  pending: PendingTabAction | null
  resolve: () => void
  registerGuard: (id: string, key: string, guard: TabGuard) => () => void
}

export function useWorkspaceTabs(): WorkspaceTabs {
  const storage = useWorkspaceSession()
  const { session, setSession, getSession } = storage
  const guards = useRef(new Map<string, Map<string, TabGuard>>())
  const [pending, setPending] = useState<PendingTabAction | null>(null)
  const pendingRef = useRef(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const detaching = useRef(false)
  const [transferring, setTransferring] = useState(false)
  const [closing, setClosing] = useState(false)
  const closingSave = useRef(false)
  const previewPrompt = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chord = useRef(false)
  const chordTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(
    () => () => {
      if (previewPrompt.current) clearTimeout(previewPrompt.current)
      clearTimeout(chordTimer.current)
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
  const protect = (
    tab: WorkspaceTab | WorkspaceTab[] | undefined,
    proceed: () => void,
    preview = false,
    innerOnly = false
  ): void => {
    if (pendingRef.current) return
    const targets = Array.isArray(tab) ? tab : tab ? [tab] : []
    const dirty = targets
      .flatMap((tab) =>
        [...(guards.current.get(tab.id)?.entries() ?? [])]
          .filter(([key]) => !innerOnly || key.startsWith('inner:'))
          .map(([, guard]) => guard)
      )
      .filter(({ dirty }) => dirty)
    if (!dirty.length) {
      proceed()
      return
    }
    pendingRef.current = true
    if (preview) {
      // Give a double-click time to open permanently without replacing the dirty preview.
      previewPrompt.current = setTimeout(() => {
        previewPrompt.current = null
        const current = targets
          .flatMap((tab) => [...(guards.current.get(tab.id)?.values() ?? [])])
          .filter(({ dirty }) => dirty)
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
    const groups = workspaceGroups(session.layout)
    const targetGroup =
      groups.find((group) => group.id === session.activeGroupId && !group.locked) ??
      groups.find((group) => !group.locked)
    const replaced =
      !permanent && !existing
        ? session.tabs.find(
            (tab) => tab.groupId === targetGroup?.id && tab.temporary && tab.id !== sourceId
          )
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
  const close = (id: string, scope: TabCloseScope = 'tab'): void => {
    const targets = closeCandidates(session, id, scope)
    protect(targets, () =>
      setSession((current) =>
        closeWorkspaceTabs(
          current,
          targets.map(({ id }) => id)
        )
      )
    )
  }
  useEffect(() =>
    window.api.workspace.onCloseRequested(() => {
      if (detaching.current) return
      protect(session.tabs, () => setClosing(true))
    })
  )
  useEffect(() => {
    if (!closing || closingSave.current) return
    closingSave.current = true
    void saveWorkspaceSession(workspaceSessionId(), getSession())
      .then(() => window.api.workspace.close())
      .catch((error: unknown) =>
        setActionError(
          error instanceof Error ? error.message : 'Could not save the floating window.'
        )
      )
      .finally(() => {
        closingSave.current = false
        setClosing(false)
      })
  }, [closing, getSession])
  const focus = (id: string, mode: 'single' | 'toggle' | 'range' = 'single'): void =>
    setSession((current) => selectTab(current, id, mode))
  const adjacent = (step: number): void => setSession((current) => selectAdjacentTab(current, step))
  const focusGroup = (side: SplitSide): void => {
    const target = adjacentGroup(session, side)
    const group = workspaceGroups(session.layout).find(({ id }) => id === target)
    if (group?.activeId) focus(group.activeId)
    else if (target) setSession((current) => ({ ...current, activeGroupId: target }))
  }
  const focusView = (id: string, inner: boolean): void =>
    setSession((current) => ({
      ...selectTab(current, id, 'single'),
      innerFocusedId: inner ? id : undefined
    }))
  const pin = (id: string): void => setSession((current) => pinTab(current, id))
  const reopen = (): void => setSession(reopenTab)
  const preset = (preset: WorkspacePreset): void =>
    setSession((current) => applyPreset(current, preset))
  const lock = (id: string): void => setSession((current) => toggleGroupLock(current, id))
  const maximize = (id: string): void =>
    setSession((current) => ({
      ...current,
      maximizedGroupId: current.maximizedGroupId === id ? undefined : id
    }))
  const splitInside = (id: string, direction?: 'horizontal' | 'vertical'): void => {
    const tab = session.tabs.find((tab) => tab.id === id)
    const proceed = (): void =>
      setSession((current) => ({
        ...current,
        tabs: current.tabs.map((tab) =>
          tab.id === id
            ? {
                ...tab,
                temporary: false,
                innerView:
                  tab.innerView && !direction
                    ? undefined
                    : { direction: direction ?? 'horizontal', values: tab.innerView?.values ?? {} }
              }
            : tab
        )
      }))
    if (tab?.innerView && !direction) protect(tab, proceed, false, true)
    else proceed()
  }
  const detach = (ids: string[], copy = false, position?: { x: number; y: number }): void => {
    if (detaching.current || pendingRef.current) return
    const source = getSession().tabs.filter((tab) => ids.includes(tab.id))
    if (!source.length) return
    const transferError = source
      .flatMap((tab) => [...(guards.current.get(tab.id)?.values() ?? [])])
      .find((guard) => guard.transferError)?.transferError
    if (transferError) {
      setActionError(transferError)
      return
    }
    detaching.current = true
    setTransferring(true)
    setActionError(null)
    const windowId = crypto.randomUUID()
    const groupId = crypto.randomUUID()
    const tabs = source.map((tab) => ({
      ...tab,
      id: copy ? crypto.randomUUID() : tab.id,
      groupId,
      temporary: false
    }))
    const detached: WorkspaceSession = {
      tabs,
      layout: { kind: 'group', id: groupId, activeId: tabs[0].id },
      activeGroupId: groupId
    }
    void saveWorkspaceSession(windowId, detached)
      .then(() =>
        window.api.workspace.open({
          id: windowId,
          ...(position
            ? {
                bounds: {
                  x: Math.round(position.x),
                  y: Math.round(position.y),
                  width: 900,
                  height: 670
                }
              }
            : {})
        })
      )
      .then(() => {
        if (!copy)
          setSession((current) =>
            pruneWorkspace({
              ...current,
              tabs: current.tabs.filter((tab) => !ids.includes(tab.id))
            })
          )
      })
      .catch((error: unknown) =>
        setActionError(error instanceof Error ? error.message : 'Could not open a floating window.')
      )
      .finally(() => {
        detaching.current = false
        setTransferring(false)
      })
  }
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
    (id: string, entityId: string, projectId: string | null): void => {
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
      if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return
      if (event.target instanceof Element && event.target.closest('[data-terminal-panel]')) return
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
        event.target instanceof Element &&
        event.target.closest('[data-supporting-tabs]')
      )
        return
      if (pendingRef.current || document.querySelector('[role="dialog"]')) return
      const command = event.ctrlKey || event.metaKey
      const consume = (): void => {
        event.preventDefault()
        event.stopPropagation()
      }
      const id = activeTabId(session)
      if (chord.current) {
        chord.current = false
        clearTimeout(chordTimer.current)
        const key = event.code === 'Backslash' ? '\\' : event.key.toLowerCase()
        const side = arrowSides[event.key]
        if (side && command && id) {
          const target = adjacentGroup(session, side)
          if (target) {
            consume()
            drop({ tabId: id }, target)
            return
          }
        }
        if (side && !command && id) {
          consume()
          const inner = side === 'right' || side === 'bottom'
          document.getElementById(`panel-${id}${inner ? '-inner' : ''}`)?.focus()
          return
        }
        if (key === 'm') {
          consume()
          maximize(session.activeGroupId)
          return
        }
        if (key === 'w' && id) {
          consume()
          close(id, 'group')
          return
        }
        if (key === 'enter' && id) {
          consume()
          pin(id)
          return
        }
        if (key === 'o' && id) {
          consume()
          detach([id], true)
          return
        }
        if (key === '\\' && id && command && event.shiftKey) {
          consume()
          splitInside(id)
          return
        }
      }
      if (command && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k' && id) {
        consume()
        chord.current = true
        chordTimer.current = setTimeout(() => {
          chord.current = false
        }, 2000)
        return
      }
      if (command && event.shiftKey && event.key.toLowerCase() === 't') {
        consume()
        reopen()
        return
      }
      if (command && !event.shiftKey && event.key === '\\' && id) {
        consume()
        drop({ tabId: id }, session.activeGroupId, undefined, 'right', true)
        return
      }
      if (command && ['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(event.key)) {
        const group = workspaceGroups(session.layout)[Number(event.key) - 1]
        if (group) {
          consume()
          if (group.activeId) focus(group.activeId)
          else setSession((current) => ({ ...current, activeGroupId: group.id }))
        }
        return
      }
      if (command && (event.key === 'Tab' || event.key === 'PageUp' || event.key === 'PageDown')) {
        consume()
        if (event.shiftKey && event.key !== 'Tab' && id) {
          const siblings = session.tabs.filter((tab) => tab.groupId === session.activeGroupId)
          const index = siblings.findIndex((tab) => tab.id === id)
          const beforeId =
            event.key === 'PageUp' ? siblings[index - 1]?.id : siblings[index + 2]?.id
          if (
            (event.key === 'PageUp' && index > 0) ||
            (event.key === 'PageDown' && index < siblings.length - 1)
          )
            setSession((current) => moveTab(current, id, current.activeGroupId, beforeId))
          return
        }
        adjacent(event.shiftKey || event.key === 'PageUp' ? -1 : 1)
        return
      }
      if (command && event.key.toLowerCase() === 'w' && id) {
        consume()
        close(id)
        return
      }
      if (
        command &&
        event.altKey &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
      ) {
        const side = arrowSides[event.key]!
        const target = adjacentGroup(session, side)
        if (target) {
          consume()
          focusGroup(side)
        }
        return
      }
      if (
        event.key === 'F4' &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        activeTabId(session)
      ) {
        consume()
        close(activeTabId(session)!)
      } else if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        ['ArrowLeft', 'ArrowRight'].includes(event.key)
      ) {
        consume()
        adjacent(event.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', handleKey, true)
    return () => {
      window.removeEventListener('keydown', handleKey, true)
    }
  })
  return {
    ...storage,
    open,
    close,
    focus,
    adjacent,
    focusGroup,
    focusView,
    pin,
    reopen,
    preset,
    lock,
    maximize,
    splitInside,
    detach,
    transferring,
    drop,
    promote,
    adoptConversation,
    pending,
    resolve,
    registerGuard,
    error: actionError ?? storage.error
  }
}
