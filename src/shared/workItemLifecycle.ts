import type { ImplementationRun } from './implementationRuns.ts'
import type { WorkItemTimelineEntry } from './workItemTimeline.ts'

export const workItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'implementation_complete',
  'review',
  'completed'
] as const
export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]

export function getWorkItemLifecycle(
  timeline: readonly WorkItemTimelineEntry[],
  runs: readonly ImplementationRun[] = []
): WorkItemLifecycle {
  let state: WorkItemLifecycle = 'draft'
  for (const entry of timeline) {
    switch (entry.type) {
      case 'work_item_created':
      case 'moved_to_draft':
        state = 'draft'
        break
      case 'moved_to_planning':
        state = 'planning'
        break
      case 'planning_requested':
      case 'implementation_plan_ready':
      case 'implementation_plan_failed':
      case 'implementation_plan_rejected':
      case 'implementation_plan_requested':
      case 'execution_proposal_requested':
        if (state === 'draft') state = 'planning'
        break
      case 'moved_to_implementing':
      case 'implementation_started':
        state = 'implementing'
        break
      case 'implementation_plan_accepted':
        if (state === 'draft') state = 'planning'
        if (state === 'implementation_complete' || state === 'review' || state === 'completed')
          state = 'implementing'
        break
      case 'implementation_accepted':
        state = 'implementation_complete'
        break
      case 'moved_to_review':
        state = 'review'
        break
      case 'moved_to_complete':
        state = 'completed'
        break
    }
  }
  const run = runs.at(-1)
  if (run && state !== 'completed' && state !== 'draft' && run.status !== 'completed')
    return 'implementing'
  return state
}
