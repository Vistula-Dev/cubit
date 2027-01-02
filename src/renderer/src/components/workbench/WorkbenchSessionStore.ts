import { SettleTimer } from './SettleTimer.ts'
import { defaultWindowState, type WindowState } from '../../models/windowState.ts'
import { messageValueKey } from './workbenchStorage.ts'
import { emptyWorkbench, type WorkbenchSession } from '../../models/workbenchTabs.ts'

type SessionChange = WorkbenchSession | ((current: WorkbenchSession) => WorkbenchSession)

export class WorkbenchSessionStore {
  private current = emptyWorkbench
  private rendered = this.current
  private readonly listeners = new Set<() => void>()
  private readonly pendingValues = new Map<
    string,
    { id: string; inner: boolean; key: string; value: unknown }
  >()
  private readonly pendingDrafts = new Map<
    string,
    { id: string; inner: boolean; read: () => string }
  >()
  private readonly valueTimer = new SettleTimer(() => this.flushValues())
  private readonly valueListeners = new Set<() => void>()
  private readonly writers = new Set<(structural: boolean) => void>()

  getSession = (): WorkbenchSession => {
    this.flushValues()
    return this.current
  }
  // Draft changes notify persistence without invalidating the workspace render snapshot.
  getSnapshot = (): WorkbenchSession => this.rendered
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  subscribeValues = (listener: () => void): (() => void) => {
    this.valueListeners.add(listener)
    return () => this.valueListeners.delete(listener)
  }
  getValue = (id: string, inner: boolean, key: string): unknown => {
    const tab = this.current.tabs.find((item) => item.id === id)
    return (inner ? tab?.innerView?.values : tab?.values)?.[key]
  }
  /** Includes a queued value, which subscribers do not see until it is flushed. */
  getLatestValue = (id: string, inner: boolean, key: string): unknown => {
    const queued = this.pendingValues.get(JSON.stringify([id, inner, key]))
    return queued ? queued.value : this.getValue(id, inner, key)
  }
  setValue = (
    id: string,
    inner: boolean,
    key: string,
    value: unknown | ((current: unknown) => unknown)
  ): void => {
    const change: SessionChange = (session) => {
      const tab = session.tabs.find((item) => item.id === id)
      if (!tab || (inner && !tab.innerView)) return session
      const values = inner ? tab.innerView!.values : tab.values
      const next =
        typeof value === 'function' ? (value as (current: unknown) => unknown)(values[key]) : value
      if (Object.is(next, values[key])) return session
      return {
        ...session,
        tabs: session.tabs.map((item) =>
          item !== tab
            ? item
            : inner
              ? { ...tab, innerView: { ...tab.innerView!, values: { ...values, [key]: next } } }
              : { ...tab, values: { ...values, [key]: next } }
        )
      }
    }
    const next = change(this.current)
    if (next === this.current) return
    this.beforeRestore?.push(change)
    this.update(next, false)
  }
  getWindowState = (): WindowState => this.current.windowState ?? defaultWindowState
  /** Notifies only value subscribers, so panels and focus never redraw the editors. */
  setWindowState = (update: (current: WindowState) => WindowState): void => {
    const change = (session: WorkbenchSession): WorkbenchSession => {
      const current = session.windowState ?? defaultWindowState
      const next = update(current)
      return next === current ? session : { ...session, windowState: next }
    }
    this.beforeRestore?.push(change)
    this.update(change(this.current), false)
  }
  queueValue = (id: string, inner: boolean, key: string, value: unknown): void => {
    this.pendingValues.set(JSON.stringify([id, inner, key]), { id, inner, key, value })
    this.valueTimer.schedule()
  }
  flushValues = (): void => {
    this.valueTimer.cancel()
    const pending = [...this.pendingValues.values()]
    this.pendingValues.clear()
    const drafts = [...this.pendingDrafts.values()]
    this.pendingDrafts.clear()
    for (const { id, inner, key, value } of pending) this.setValue(id, inner, key, value)
    for (const { id, inner, read } of drafts) this.setValue(id, inner, messageValueKey, read())
  }
  onChange = (listener: (structural: boolean) => void): (() => void) => {
    this.writers.add(listener)
    return () => this.writers.delete(listener)
  }
  // Changes made before the saved session loads, replayed on top of it so early clicks survive.
  private beforeRestore: SessionChange[] | null = []
  setSession = (change: SessionChange): void => {
    this.flushValues()
    this.beforeRestore?.push(change)
    this.update(typeof change === 'function' ? change(this.current) : change, true)
  }
  restore = (saved: WorkbenchSession): void => {
    const changes = this.beforeRestore ?? []
    this.beforeRestore = null
    this.update(
      changes.reduce<WorkbenchSession>(
        (session, change) => (typeof change === 'function' ? change(session) : change),
        saved
      ),
      true
    )
  }
  getDraft = (id: string, inner: boolean): string => {
    const pending = this.pendingDrafts.get(JSON.stringify([id, inner]))
    if (pending) return pending.read()
    const tab = this.current.tabs.find((tab) => tab.id === id)
    const value = (inner ? tab?.innerView?.values : tab?.values)?.[messageValueKey]
    return typeof value === 'string' ? value : ''
  }
  queueDraft = (id: string, inner: boolean, read: () => string): void => {
    this.pendingDrafts.set(JSON.stringify([id, inner]), { id, inner, read })
    this.valueTimer.schedule()
  }
  setDraft = (id: string, inner: boolean, html: string): void => {
    this.pendingDrafts.delete(JSON.stringify([id, inner]))
    this.setValue(id, inner, messageValueKey, html)
  }

  private update(next: WorkbenchSession, render: boolean): void {
    if (next === this.current) return
    this.current = next
    if (render) {
      this.rendered = next
      for (const listener of this.listeners) listener()
    }
    for (const listener of this.valueListeners) listener()
    for (const writer of this.writers) writer(render)
  }
}
