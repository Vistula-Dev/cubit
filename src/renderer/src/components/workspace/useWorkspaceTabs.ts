import type { WorkspaceSessionStore } from './WorkspaceSessionStore'
import { useCallback, useState } from 'react'
import {
  contentKey,
  openTab,
  selectAdjacentTab,
  workspaceGroups,
  type TabContent,
  type WorkspaceSession
} from '../../models/workspaceTabs'
import type { SplitSide } from '../../models/workspaceTabs'
import { dropWorkspaceTab, type WorkspaceDrag } from '../../models/workspaceDrag'
import { useTabDetach, type TabDetach } from './useTabDetach'
import { useTabGuards, type TabGuards } from './useTabGuards'
import { useWindowClose } from './useWindowClose'
import { useWorkspaceSession } from './useWorkspaceSession'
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
} from './workspaceActions'

export interface WorkspaceTabs
  extends
    Pick<TabGuards, 'pending' | 'resolve' | 'registerGuard'>,
    Pick<TabDetach, 'detach' | 'transferring'> {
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
  drop: (
    drag: WorkspaceDrag,
    groupId: string,
    beforeId?: string,
    side?: SplitSide,
    copy?: boolean
  ) => void
  promote: (id: string) => void
  adoptConversation: (id: string, entityId: string, projectId: string | null) => void
}

export function useWorkspaceTabs(): WorkspaceTabs {
  const storage = useWorkspaceSession()
  const { session, setSession, getSession } = storage
  const guards = useTabGuards()
  const { protect, cancelPreview, pending, resolve, registerGuard } = guards
  const [actionError, setActionError] = useState<string | null>(null)
  const { detach, transferring, isDetaching } = useTabDetach({
    getSession,
    setSession,
    guards,
    onError: setActionError
  })
  useWindowClose({ session, getSession, protect, isDetaching, onError: setActionError })
  const open = (content: TabContent, permanent = false, sourceId?: string): void => {
    if (permanent) cancelPreview()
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
      replaced ? [replaced] : [],
      () =>
        setSession((current) =>
          openTab(current, content, permanent, crypto.randomUUID(), sourceId)
        ),
      { preview: true }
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
    if (tab?.innerView && !direction) protect([tab], proceed, { innerOnly: true })
    else proceed()
  }
  const drop = (
    drag: WorkspaceDrag,
    groupId: string,
    beforeId?: string,
    side?: SplitSide,
    copy = false
  ): void => {
    if (guards.isWaiting()) return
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
