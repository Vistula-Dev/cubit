import { emptyWorkspace, type WorkspaceSession } from '../../models/workspaceTabs.ts'

type SessionChange = WorkspaceSession | ((current: WorkspaceSession) => WorkspaceSession)

export class WorkspaceSessionStore {
  private current = emptyWorkspace
  private rendered = this.current
  private readonly listeners = new Set<() => void>()
  private readonly writers = new Set<(structural: boolean) => void>()

  getSession = (): WorkspaceSession => this.current
  // Draft changes notify persistence without invalidating the workspace render snapshot.
  getSnapshot = (): WorkspaceSession => this.rendered
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  onChange = (listener: (structural: boolean) => void): (() => void) => {
    this.writers.add(listener)
    return () => this.writers.delete(listener)
  }
  // Changes made before the saved session loads, replayed on top of it so early clicks survive.
  private beforeRestore: SessionChange[] | null = []
  setSession = (change: SessionChange): void => {
    this.beforeRestore?.push(change)
    this.update(typeof change === 'function' ? change(this.current) : change, true)
  }
  restore = (saved: WorkspaceSession): void => {
    const changes = this.beforeRestore ?? []
    this.beforeRestore = null
    this.update(
      changes.reduce<WorkspaceSession>(
        (session, change) => (typeof change === 'function' ? change(session) : change),
        saved
      ),
      true
    )
  }
  getDraft = (id: string, inner: boolean): string => {
    const tab = this.current.tabs.find((tab) => tab.id === id)
    const value = (inner ? tab?.innerView?.values : tab?.values)?.['message-html']
    return typeof value === 'string' ? value : ''
  }
  setDraft = (id: string, inner: boolean, html: string): void => {
    const tab = this.current.tabs.find((tab) => tab.id === id)
    if (!tab || (inner && !tab.innerView) || this.getDraft(id, inner) === html) return
    const values = { ...(inner ? tab.innerView!.values : tab.values), 'message-html': html }
    this.update(
      {
        ...this.current,
        tabs: this.current.tabs.map((item) =>
          item !== tab
            ? item
            : inner
              ? { ...tab, innerView: { ...tab.innerView!, values } }
              : { ...tab, values }
        )
      },
      false
    )
  }
  private update(next: WorkspaceSession, render: boolean): void {
    if (next === this.current) return
    this.current = next
    if (render) {
      this.rendered = next
      for (const listener of this.listeners) listener()
    }
    for (const writer of this.writers) writer(render)
  }
}
