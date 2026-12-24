import { SettleTimer } from './SettleTimer.ts'
import type { WorkbenchSessionStore } from './WorkbenchSessionStore.ts'

/** Debounces quiet edits while saving navigation changes immediately. */
export class SessionPersistence {
  private readonly timer = new SettleTimer(() => this.save())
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
      else this.timer.schedule()
    })
    this.save()
  }

  private save(): void {
    this.store.flushValues()
    this.timer.cancel()
    this.write()
  }

  flush = (): void => {
    this.store.flushValues()
    if (this.timer.pending) this.save()
  }

  stop(): void {
    this.flush()
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }
}
