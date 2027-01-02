import { useEffect, useRef, useSyncExternalStore } from 'react'
import type {
  WorkbenchWindowId,
  WorkbenchWindowSummary,
  WorkbenchWindowView
} from '../../../shared/workbenchWindows'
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

export function buildWindowViews(workbench: Workbench): WorkbenchWindowView[] {
  const activeId = activeTabId(workbench.tabs.session)
  return workbench.tabs.session.tabs.map((tab) => {
    const title = tabTitle(tab, workbench).trim() || 'Untitled'
    const active = tab.id === activeId
    const { content } = tab
    if (content.kind === 'inbox' || content.kind === 'dailyBriefing') {
      return { kind: content.kind, entityId: null, title, ...(active ? { active: true } : {}) }
    }
    if (content.kind === 'conversation') {
      return {
        kind: 'conversation',
        entityId: content.entityId,
        projectId: content.projectId,
        title,
        ...(active ? { active: true } : {})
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
  const serialized = workbench.ready ? JSON.stringify(buildWindowViews(workbench)) : null
  useEffect(() => {
    startSync()
  }, [])
  useEffect(() => {
    if (serialized === null || serialized === lastReported.current) return
    lastReported.current = serialized
    const views = JSON.parse(serialized) as WorkbenchWindowView[]
    void window.api.workspace.reportViews({ views }).catch(() => undefined)
  }, [serialized])
}

export function useWindowList(): {
  windows: WorkbenchWindowSummary[]
  currentWindowId: WorkbenchWindowId
} {
  const windows = useSyncExternalStore(subscribe, getSnapshot)
  return { windows, currentWindowId: currentWorkbenchWindowId() }
}
