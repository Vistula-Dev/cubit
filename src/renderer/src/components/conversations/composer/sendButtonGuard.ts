/** Ignore clicks right after Send and Stop swap so a double-click cannot trigger the other one. */
export const BUTTON_SWAP_GUARD_MS = 250

export function isWithinSwapGuard(swappedAt: number, now: number): boolean {
  return now - swappedAt < BUTTON_SWAP_GUARD_MS
}
