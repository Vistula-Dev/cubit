import type { WorkItemTimelineEntry } from './workItemTimeline.ts'

export const workItemLifecycleStates = [
  'draft',
  'planning',
  'planning_completed',
  'implementing',
  'review',
  'completed',
  'implementation_pending',
  'implementation_paused',
  'implementation_failed',
  'implementation_cancelled',
  'checking',
  'checks_failed',
  'implementation_complete'
] as const

export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]

export function getWorkItemLifecycle(
  timeline: readonly WorkItemTimelineEntry[]
): WorkItemLifecycle {
  for (let index = timeline.length - 1; index >= 0; index--) {
    const entry = timeline[index]
    switch (entry.type) {
      case 'planning_requested':
      case 'moved_to_planning':
        return 'planning'
      case 'moved_to_implementing':
        return 'implementing'
      case 'moved_to_review':
        return 'review'
      case 'moved_to_complete':
        return 'completed'
      case 'execution_proposal_requested':
      case 'execution_proposal_ready':
        return 'planning'
      case 'execution_proposal_failed':
        return 'planning'
      case 'implementation_plan_requested':
      case 'implementation_plan_rejected':
        return 'planning'
      case 'implementation_plan_ready':
        return 'planning'
      case 'implementation_plan_failed':
        return 'planning'
      case 'implementation_plan_accepted':
        return 'planning_completed'
      case 'implementation_started':
      case 'implementation_resumed':
        return 'implementing'
      case 'implementation_paused':
        return 'implementation_paused'
      case 'implementation_finished':
        return 'implementation_complete'
      case 'checks_started':
        return 'checking'
      case 'checks_complete':
        return entry.payload.failed || entry.payload.cancelled
          ? 'checks_failed'
          : 'implementation_complete'
      case 'implementation_error':
        if (entry.payload.terminal) return 'implementation_failed'
        break
      case 'implementation_cancelled':
        return 'implementation_cancelled'
      case 'moved_to_draft':
      case 'work_item_created':
        return 'draft'
    }
  }
  return 'draft'
}
