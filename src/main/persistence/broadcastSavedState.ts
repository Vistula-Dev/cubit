import type { WorkItemData } from '../../shared/projects.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import type { PersistenceService } from './PersistenceService.ts'

function projectRun(run: Run): Run {
  if (!run.stageResult) return run
  const { content, changedFiles, acceptedAt } = run.stageResult
  return { ...run, stageResult: { content, changedFiles, acceptedAt } }
}
export function projectWorkItems(items: WorkItemData[]): WorkItemData[] {
  return items.map((item) => ({
    ...item,
    implementationRuns: item.implementationRuns.map(projectRun),
    reviewRuns: item.reviewRuns.map(projectRun)
  }))
}

/** Sends every window the saved Projects, Work Items, and Ideas whenever a save changes them. */
export function broadcastSavedState(
  ipc: Pick<TrustedIpc, 'broadcast'>,
  persistence: PersistenceService
): void {
  persistence.onSaved(({ ideas, projects, workItems }, previous) => {
    if (projects !== previous.projects || workItems !== previous.workItems)
      ipc.broadcast('projects:changed', {
        ok: true,
        projects,
        workItems: projectWorkItems(workItems)
      })
    if (ideas !== previous.ideas) ipc.broadcast('ideas:changed', { ok: true, ideas })
  })
}
