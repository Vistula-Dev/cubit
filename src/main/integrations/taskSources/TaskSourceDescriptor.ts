import {
  taskSourceNames,
  type TaskSourceVendor
} from '../../../shared/integrations/taskSources/externalTask.ts'

/** How one task source differs from the others. */
export interface TaskSourceDescriptor {
  vendor: TaskSourceVendor
  label: string
  taskLabel: string
  bindingKey: 'taskSource' | 'githubIssuesSource'
  publicationKey: (typeof publicationKeys)[number]
  contentLimit: number
  /** What a List's mappings set when Cubit's stage changes. */
  mappedField: 'status' | 'labels'
  /** The statuses a task can have if they do not come from its List. */
  statuses: readonly string[] | null
  /** Whether sending right after a stage change needs the user's permission for the Project. */
  asksForStageUpdates: boolean
}

export const publicationKeys = ['clickUpPublication', 'githubIssuePublication'] as const

export const clickUpSource: TaskSourceDescriptor = {
  vendor: 'clickup',
  ...taskSourceNames.clickup,
  bindingKey: 'taskSource',
  publicationKey: 'clickUpPublication',
  contentLimit: 100_000,
  mappedField: 'status',
  statuses: null,
  asksForStageUpdates: true
}

export const githubIssuesSource: TaskSourceDescriptor = {
  vendor: 'github',
  ...taskSourceNames.github,
  bindingKey: 'githubIssuesSource',
  publicationKey: 'githubIssuePublication',
  contentLimit: 65_000,
  mappedField: 'labels',
  statuses: ['open', 'closed'],
  asksForStageUpdates: false
}
