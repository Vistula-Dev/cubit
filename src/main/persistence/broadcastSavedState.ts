import type { TrustedIpc } from '../TrustedIpc.ts'
import type { PersistenceService } from './PersistenceService.ts'

/** Sends every window the saved Projects, Work Items, and Ideas whenever a save changes them. */
export function broadcastSavedState(ipc: TrustedIpc, persistence: PersistenceService): void {
  persistence.onSaved(({ ideas, projects, workItems }, previous) => {
    if (projects !== previous.projects || workItems !== previous.workItems)
      ipc.broadcast('workspace:projects-changed', { ok: true, projects, workItems })
    if (ideas !== previous.ideas) ipc.broadcast('ideas:changed', { ok: true, ideas })
  })
}
