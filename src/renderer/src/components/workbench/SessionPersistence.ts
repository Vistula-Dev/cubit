import type { WorkbenchSessionStore } from './WorkbenchSessionStore.ts'

/** Debounces quiet edits while saving navigation changes immediately. */
export class SessionPersistence {
  private timer: ReturnType<typeof setTimeout> | undefined
  private unsubscribe: (() => void) | undefined

  private readonly store: WorkbenchSessionStore
  private readonly write: () => void

  constructor(store: WorkbenchSessionStore, write: () => void) {
    this.store = store
    this.write = write
  }

  start(): void {
    this.unsubscribe = this.store.onChange((structural) => {
      if (structural) this.save()
      else {
        clearTimeout(this.timer)
        this.timer = setTimeout(this.save, 150)
      }
    })
    this.save()
  }

  private save = (): void => {
    this.store.flushValues()
    clearTimeout(this.timer)
    this.timer = undefined
    this.write()
  }

  flush = (): void => {
    this.store.flushValues()
    if (this.timer !== undefined) this.save()
  }

  stop(): void {
    this.flush()
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }
}
