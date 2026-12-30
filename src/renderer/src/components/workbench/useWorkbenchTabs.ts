import type { WorkbenchSessionStore } from './WorkbenchSessionStore'
import { useCallback, useState } from 'react'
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
  useWindowClose({ session, getSession, protect, transferring, onError: setActionError })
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
        setSession((current) =>
          openTab(current, content, crypto.randomUUID(), {
            permanent,
            sourceId,
            keep: transferring
          })
        )
      },
      { preview: true }
    )
  }
  const close = (id: string, scope: TabCloseScope = 'tab'): void => {
    const targets = closeCandidates(session, id, scope).filter(({ id }) => !transferring.has(id))
    protect(targets, () =>
      setSession((current) =>
        closeWorkbenchTabs(
          current,
          targets.map(({ id }) => id)
        )
      )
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
  const reopen = (): void => setSession(reopenTab)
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
    setSession((current) => dropWorkbenchTab(current, drag, destination))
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
