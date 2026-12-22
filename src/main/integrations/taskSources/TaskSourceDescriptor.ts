import type { ExternalTask } from '../../../shared/integrations/taskSources/externalTask.ts'

/** How one task source differs from the others. */
export interface TaskSourceDescriptor {
  vendor: ExternalTask['vendor']
  label: string
  taskLabel: string
  bindingKey: 'taskSource' | 'githubIssuesSource'
  publicationKey: (typeof publicationKeys)[number]
  contentLimit: number
  /** What a List's mappings set when Cubit's stage changes. */
  mappedField: 'status' | 'labels'
  /** The statuses a task can have if they do not come from its List. */
  statuses: readonly string[] | null
  /** Whether a refresh finds the assigned tasks of the connected Lists. */
  findsAssignedTasks: boolean
}

export const publicationKeys = ['clickUpPublication', 'githubIssuePublication'] as const

export const clickUpSource: TaskSourceDescriptor = {
  vendor: 'clickup',
  label: 'ClickUp',
  taskLabel: 'ClickUp task',
  bindingKey: 'taskSource',
  publicationKey: 'clickUpPublication',
  contentLimit: 100_000,
  mappedField: 'status',
  statuses: null,
  findsAssignedTasks: true
}

export const githubIssuesSource: TaskSourceDescriptor = {
  vendor: 'github',
  label: 'GitHub Issues',
  taskLabel: 'GitHub Issue',
  bindingKey: 'githubIssuesSource',
  publicationKey: 'githubIssuePublication',
  contentLimit: 65_000,
  mappedField: 'labels',
  statuses: ['open', 'closed'],
  findsAssignedTasks: false
}
