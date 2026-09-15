import type { WorkItemTimelineEntry } from './workItemTimeline.ts'

export const workItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'review',
  'completed',
  'execution_proposal',
  'execution_proposal_failed'
] as const

export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]

export function getWorkItemLifecycle(
  timeline: readonly WorkItemTimelineEntry[]
): WorkItemLifecycle {
  for (let index = timeline.length - 1; index >= 0; index--) {
    switch (timeline[index].type) {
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
        return 'execution_proposal'
      case 'execution_proposal_failed':
        return 'execution_proposal_failed'
      case 'moved_to_draft':
      case 'work_item_created':
        return 'draft'
    }
  }
  return 'draft'
}
