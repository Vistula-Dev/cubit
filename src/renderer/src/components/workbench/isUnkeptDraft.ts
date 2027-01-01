import type { PendingTabAction } from './useTabGuards'

/** Whether a close waits only for drafts that need no question once all of their parts are stored. */
export function isUnkeptDraft(pending: PendingTabAction | null): boolean {
  return !!pending && !pending.close && pending.guards.every(({ unkept }) => unkept)
}
