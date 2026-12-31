/** Ignore clicks right after Send and Stop swap so a double-click cannot trigger the other one. */
export const BUTTON_SWAP_GUARD_MS = 250

export interface DraftShape {
  hasText: boolean
  severalLines: boolean
}

/** Tracks what SendButton shows about the text, so that only it redraws, and only on a change. */
export class DraftShapeStore {
  private shape: DraftShape
  private readonly listeners = new Set<() => void>()

  constructor(initial: DraftShape) {
    this.shape = initial
  }

  getSnapshot = (): DraftShape => this.shape

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  set(next: DraftShape): void {
    if (this.shape.hasText === next.hasText && this.shape.severalLines === next.severalLines) return
    this.shape = next
    for (const listener of this.listeners) listener()
  }
}
