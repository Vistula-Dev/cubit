import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type {
  WorkbenchWindowId,
  WorkbenchWindowSummary,
  WorkbenchWindowView
} from '../../../shared/workbenchWindows'
import { holdsMessage } from '../components/workbench/unsentMessage'
import { attachmentValueKey, messageValueKey } from '../components/workbench/workbenchStorage'
import { workbenchSessionId } from '../components/workbench/useWorkbenchSession'
import { activeTabId } from '../models/workbenchTabs'
import { tabTitle, type Workbench } from './useWorkbench'

const MAIN_WINDOW_ID: WorkbenchWindowId = 'main'

let currentWindows: WorkbenchWindowSummary[] = []
const listeners = new Set<() => void>()
let started = false
let receivedPush = false

function publish(next: WorkbenchWindowSummary[]): void {
  currentWindows = next
  listeners.forEach((listener) => listener())
}

function startSync(): void {
  if (started) return
  started = true
  receivedPush = false
  window.api.workspace.onWindowsChanged((windows) => {
    receivedPush = true
    publish(windows)
  })
  void window.api.workspace
    .list()
    .then((reply) => {
      if (reply.ok && !receivedPush) publish(reply.windows)
    })
    .catch(() => undefined)
}

function subscribe(listener: () => void): () => void {
  startSync()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): WorkbenchWindowSummary[] {
  return currentWindows
}

export function currentWorkbenchWindowId(): WorkbenchWindowId {
  const sessionId = workbenchSessionId()
  return sessionId === 'current' ? MAIN_WINDOW_ID : sessionId
}

function viewHoldsMessage({ getValue }: Workbench['tabs'], id: string): boolean {
  return [false, true].some((inner) =>
    holdsMessage({
      [messageValueKey]: getValue(id, inner, messageValueKey),
      [attachmentValueKey]: getValue(id, inner, attachmentValueKey)
    })
  )
}

export function buildWindowViews(workbench: Workbench): WorkbenchWindowView[] {
  const activeId = activeTabId(workbench.tabs.session)
  return workbench.tabs.session.tabs.map((tab) => {
    const title = tabTitle(tab, workbench).trim() || 'Untitled'
    const active = tab.id === activeId
    const { content } = tab
    if (content.kind === 'inbox') {
      return { kind: 'inbox', entityId: null, title, ...(active ? { active: true } : {}) }
    }
    if (content.kind === 'conversation') {
      return {
        kind: 'conversation',
        entityId: content.entityId,
        projectId: content.projectId,
        title,
        ...(active ? { active: true } : {}),
        ...(viewHoldsMessage(workbench.tabs, tab.id) ? { unsent: true } : {})
      }
    }
    return {
      kind: content.kind,
      entityId: content.entityId,
      title,
      ...(active ? { active: true } : {})
    }
  })
}

export function useReportWindowViews(workbench: Workbench): void {
  const lastReported = useRef<string | null>(null)
  const latest = useRef(workbench)
  const report = useCallback((): void => {
    if (!latest.current.ready) return
    const views = buildWindowViews(latest.current)
    const serialized = JSON.stringify(views)
    if (serialized === lastReported.current) return
    lastReported.current = serialized
    void window.api.workspace.reportViews({ views }).catch(() => undefined)
  }, [])
  useEffect(() => {
    startSync()
  }, [])
  useEffect(() => {
    latest.current = workbench
    report()
  })
  // Typing changes only the values of a tab, which do not draw the window again.
  const { subscribeValues } = workbench.tabs
  useEffect(() => subscribeValues(report), [subscribeValues, report])
}

export function useWindowList(): {
  windows: WorkbenchWindowSummary[]
  currentWindowId: WorkbenchWindowId
} {
  const windows = useSyncExternalStore(subscribe, getSnapshot)
  return { windows, currentWindowId: currentWorkbenchWindowId() }
}
