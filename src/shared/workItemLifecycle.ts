export const workItemLifecycleStates = [
  'draft',
  'planning',
  'implementing',
  'awaiting_publication_approval',
  'completed',
  'failed'
] as const

export type WorkItemLifecycle = (typeof workItemLifecycleStates)[number]
