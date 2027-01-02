import type { WorkbenchSessionStore } from './WorkbenchSessionStore'
import { useCallback, useEffect, useState } from 'react'
import {
  contentKey,
  openTab,
  selectAdjacentTab,
  workbenchGroups,
  type TabContent,
  type WorkbenchSession
} from '../../models/workbenchTabs'
import type { SplitSide } from '../../models/workbenchTabs'
import {
  draggedTabIds,
  dropWorkbenchTab,
  type DropDestination,
  type WorkbenchDrag
} from '../../models/workbenchDrag'
import { useTabDetach, type TabDetach } from './useTabDetach'
import { useTabGuards, type TabGuards } from './useTabGuards'
import type { KeptTab } from './closeDrafts'
import { KeptViews, showKeptView } from './KeptViews'
import { useWindowClose } from './useWindowClose'
import { useWorkbenchSession } from './useWorkbenchSession'
import { recordRecentTabContent } from '../sidebar/search/useRecentItems'
import {
  applyPreset,
  adjacentGroup,
  closeCandidates,
  closeWorkbenchTabs,
  pinTab,
  reopenTab,
  selectTab,
  toggleGroupLock,
  type TabCloseScope,
  type WorkbenchPreset
} from './workbenchActions'

export interface WorkbenchTabs
  extends Pick<TabGuards, 'pending' | 'resolve' | 'registerGuard'>, TabDetach {
  /** Stores the views of tabs that are about to close, and returns why it failed. */
  keepViews: (tabs: KeptTab[]) => Promise<string | null>
  session: WorkbenchSession
  getSession: WorkbenchSessionStore['getSession']
  getDraft: WorkbenchSessionStore['getDraft']
  queueDraft: WorkbenchSessionStore['queueDraft']
  setDraft: WorkbenchSessionStore['setDraft']
  getValue: WorkbenchSessionStore['getValue']
  getLatestValue: WorkbenchSessionStore['getLatestValue']
  setValue: WorkbenchSessionStore['setValue']
  getWindowState: WorkbenchSessionStore['getWindowState']
  setWindowState: WorkbenchSessionStore['setWindowState']
  queueValue: WorkbenchSessionStore['queueValue']
  subscribeValues: WorkbenchSessionStore['subscribeValues']
  setSession: React.Dispatch<React.SetStateAction<WorkbenchSession>>
  loaded: boolean
  error: string | null
  open: (content: TabContent, permanent?: boolean, sourceId?: string) => void
  saveAll: () => void
  close: (id: string, scope?: TabCloseScope) => void
  focus: (id: string, mode?: 'single' | 'toggle' | 'range') => void
  adjacent: (step: number) => void
  focusGroup: (side: SplitSide) => void
  focusView: (id: string, inner: boolean) => void
  pin: (id: string) => void
  reopen: () => void
  preset: (preset: WorkbenchPreset) => void
  lock: (id: string) => void
  maximize: (id: string) => void
  splitInside: (id: string, direction?: 'horizontal' | 'vertical') => void
  drop: (drag: WorkbenchDrag, destination: DropDestination) => void
  promote: (id: string) => void
  adoptConversation: (id: string, entityId: string, projectId: string | null) => void
}

export type WindowStateAccess = Pick<
  WorkbenchTabs,
  'getWindowState' | 'setWindowState' | 'subscribeValues'
>

export function useWorkbenchTabs(): WorkbenchTabs {
  const storage = useWorkbenchSession()
  const { session, setSession, getSession } = storage
  const guards = useTabGuards()
  const { protect, cancelPreview, pending, resolve, registerGuard } = guards
  const [actionError, setActionError] = useState<string | null>(null)
  const detaching = useTabDetach({
    getSession,
    setSession,
    guards,
    onError: setActionError
  })
  const { transferring } = detaching
  useWindowClose({
    session,
    getSession,
    setSession,
    protect,
    transferring,
    onError: setActionError
  })
  const [keptViews] = useState(() => new KeptViews(window.api.drafts))
  useEffect(() => keptViews.connect(), [keptViews])
  const keepViews = (kept: KeptTab[]): Promise<string | null> => {
    const { tabs } = getSession()
    return keptViews.keep(
      kept.flatMap(({ tabId, title }) =>
        tabs.filter(({ id }) => id === tabId).map((tab) => ({ tab, title }))
      )
    )
  }
  /** Opens a new tab with the given ID, showing the drafts that were kept for its content. */
  const openKept = (
    content: TabContent,
    id: string,
    change: (session: WorkbenchSession) => WorkbenchSession
  ): void => {
    const kept = keptViews.find(content, id)
    setSession((current) => {
      const next = change(current)
      return kept ? showKeptView(next, id, kept.view) : next
    })
    if (kept) void keptViews.remove(kept.key)
  }
  const open = (content: TabContent, permanent = false, sourceId?: string): void => {
    const session = getSession()
    if (permanent) cancelPreview()
    const existing = session.tabs.find((tab) => contentKey(tab.content) === contentKey(content))
    const groups = workbenchGroups(session.layout)
    const targetGroup =
      groups.find((group) => group.id === session.activeGroupId && !group.locked) ??
      groups.find((group) => !group.locked)
    const replaced =
      !permanent && !existing
        ? session.tabs.find(
            (tab) =>
              tab.groupId === targetGroup?.id &&
              tab.temporary &&
              tab.id !== sourceId &&
              !transferring.has(tab.id)
          )
        : undefined
    protect(
      replaced ? [replaced] : [],
      () => {
        recordRecentTabContent(content)
        const id = crypto.randomUUID()
        const change = (current: WorkbenchSession): WorkbenchSession =>
          openTab(current, content, id, { permanent, sourceId, keep: transferring })
        if (existing) setSession(change)
        else openKept(content, id, change)
      },
      { preview: true }
    )
  }
  const close = (id: string, scope: TabCloseScope = 'tab'): void => {
    const targets = closeCandidates(session, id, scope).filter(({ id }) => !transferring.has(id))
    protect(
      targets,
      (outcome) =>
        setSession((current) =>
          closeWorkbenchTabs(
            current,
            targets.map(({ id }) => id),
            outcome
          )
        ),
      { closing: scope === 'tab' ? 'tab' : 'tabs' }
    )
  }
  const focus = (id: string, mode: 'single' | 'toggle' | 'range' = 'single'): void =>
    setSession((current) => selectTab(current, id, mode))
  const adjacent = (step: number): void => setSession((current) => selectAdjacentTab(current, step))
  const focusGroup = (side: SplitSide): void => {
    const target = adjacentGroup(session, side)
    const group = workbenchGroups(session.layout).find(({ id }) => id === target)
    if (group?.activeId) focus(group.activeId)
    else if (target) setSession((current) => ({ ...current, activeGroupId: target }))
  }
  const focusView = (id: string, inner: boolean): void =>
    setSession((current) => ({
      ...selectTab(current, id, 'single'),
      innerFocusedId: inner ? id : undefined
    }))
  const pin = (id: string): void => setSession((current) => pinTab(current, id))
  const reopen = (): void => {
    const tab = getSession().closedTabs?.at(-1)
    if (!tab) return
    const { tabs } = reopenTab(getSession())
    // Reopening can focus an open tab instead, which keeps what it shows.
    if (tabs.length === getSession().tabs.length) setSession(reopenTab)
    else openKept(tab.content, tab.id, reopenTab)
  }
  const preset = (preset: WorkbenchPreset): void =>
    setSession((current) => applyPreset(current, preset))
  const lock = (id: string): void => setSession((current) => toggleGroupLock(current, id))
  const maximize = (id: string): void =>
    setSession((current) => ({
      ...current,
      maximizedGroupId: current.maximizedGroupId === id ? undefined : id
    }))
  const splitInside = (id: string, direction?: 'horizontal' | 'vertical'): void => {
    if (transferring.has(id)) return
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
    if (tab?.innerView && !direction) protect([tab], proceed, { innerOnly: true })
    else proceed()
  }
  const drop = (drag: WorkbenchDrag, destination: DropDestination): void => {
    if (guards.isWaiting() || draggedTabIds(getSession(), drag).some((id) => transferring.has(id)))
      return
    if (!('content' in drag))
      return setSession((current) => dropWorkbenchTab(current, drag, destination))
    const id = crypto.randomUUID()
    openKept(drag.content, id, (current) => dropWorkbenchTab(current, drag, destination, id))
  }
  const promote = (id: string): void =>
    setSession((current) => ({
      ...current,
      tabs: current.tabs.map((tab) => (tab.id === id ? { ...tab, temporary: false } : tab))
    }))
  const adoptConversation = useCallback(
    (id: string, entityId: string, projectId: string | null): void => {
      recordRecentTabContent({ kind: 'conversation', entityId, projectId })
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
  return {
    ...storage,
    saveAll: () => {
      setActionError(null)
      void guards.saveAll(getSession().tabs).then(setActionError)
    },
    keepViews,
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
    ...detaching,
    drop,
    promote,
    adoptConversation,
    pending,
    resolve,
    registerGuard,
    error: actionError ?? storage.error
  }
}
