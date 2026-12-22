import type { Run } from './runs.ts'
import { getCurrentWorkItemTimeline, type WorkItemTimelineEntry } from './workItemTimeline.ts'

export const workItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'review',
  'completed'
] as const
export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]

export function getWorkItemLifecycle(
  timeline: readonly WorkItemTimelineEntry[],
  runs: readonly Run[] = []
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
        if (state === 'review' || state === 'completed') state = 'implementing'
        break
      case 'implementation_accepted':
      case 'moved_to_review':
        state = 'review'
        break
      case 'task_completed':
      case 'moved_to_complete':
        state = 'completed'
        break
    }
  }
  const run = runs.at(-1)
  // An unfinished Run from before the Work Item returned to Draft no longer counts.
  const isRunning =
    !!run &&
    run.status !== 'completed' &&
    getCurrentWorkItemTimeline(timeline).some(
      ({ type, agentRunId }) => type === 'implementation_started' && agentRunId === run.id
    )
  return isRunning && state !== 'completed' ? 'implementing' : state
}
