export type UndoTimerHold = 'pointer' | 'focus' | 'undo'

/** Counts down while nothing holds it, then calls `onEnd` once. */
export class UndoTimer {
  private readonly holds = new Set<UndoTimerHold>()
  private readonly onEnd: () => void
  private remaining: number
  private startedAt = 0
  private timeout: ReturnType<typeof setTimeout> | undefined

  constructor(seconds: number, onEnd: () => void) {
    this.remaining = seconds * 1000
    this.onEnd = onEnd
    this.start()
  }

  pause(hold: UndoTimerHold): void {
    if (!this.holds.size) {
      clearTimeout(this.timeout)
      this.remaining -= Date.now() - this.startedAt
    }
    this.holds.add(hold)
  }

  resume(hold: UndoTimerHold): void {
    if (this.holds.delete(hold) && !this.holds.size) this.start()
  }

  private start(): void {
    this.startedAt = Date.now()
    this.timeout = setTimeout(this.onEnd, this.remaining)
  }
}
