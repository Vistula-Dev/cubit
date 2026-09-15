export const workItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'awaiting_publication_approval',
  'completed',
  'failed'
] as const

export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]

const nextLifecycleState: Record<WorkItemLifecycle, WorkItemLifecycle | null> = {
  draft: 'planning',
  planning: 'implementing',
  implementing: 'awaiting_publication_approval',
  awaiting_publication_approval: 'completed',
  completed: null,
  failed: 'planning'
}

export function canTransitionWorkItem(
  current: WorkItemLifecycle,
  next: WorkItemLifecycle
): boolean {
  return current === next || nextLifecycleState[current] === next
}
