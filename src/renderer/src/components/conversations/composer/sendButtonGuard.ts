/** Ignore clicks right after Send and Stop swap so a double-click cannot trigger the other one. */
export const BUTTON_SWAP_GUARD_MS = 250

export function isWithinSwapGuard(swappedAt: number, now: number): boolean {
  return now - swappedAt < BUTTON_SWAP_GUARD_MS
}

/** Tracks whether the composer text is non-empty so only SendButton redraws on empty/filled flips. */
export class DraftPresence {
  private present: boolean
  private readonly listeners = new Set<() => void>()

  constructor(initial: boolean) {
    this.present = initial
  }

  getSnapshot = (): boolean => this.present

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  set(next: boolean): void {
    if (this.present === next) return
    this.present = next
    for (const listener of this.listeners) listener()
  }
}
