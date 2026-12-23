import type { WorkItemData } from '../../../shared/projects.ts'
import type {
  ExternalTask,
  TaskSourceBinding
} from '../../../shared/integrations/taskSources/externalTask.ts'
import type { RemoteTask } from './TaskSourceAdapter.ts'

/** A Work Item that is linked to an external task. */
export type LinkedItem = WorkItemData & { externalTask: ExternalTask }

export function isLinkedTo(item: WorkItemData, vendor: ExternalTask['vendor']): item is LinkedItem {
  return item.externalTask?.vendor === vendor
}

/** Whether a Project's connection still uses the account and List of a task. */
export function bindingCovers(
  binding: TaskSourceBinding | null | undefined,
  { accountId, listId }: Pick<ExternalTask, 'accountId' | 'listId'>
): binding is TaskSourceBinding {
  return binding?.accountId === accountId && binding.lists.some(({ id }) => id === listId)
}

/** The assignees of a task as one comparable value. */
export function assignment(task: RemoteTask): string {
  return task.assignees
    .map(({ id }) => id)
    .sort((a, b) => a - b)
    .join(',')
}

export function remoteFields(
  task: RemoteTask
): Pick<
  ExternalTask,
  'status' | 'assignees' | 'priority' | 'dueDate' | 'syncedAt' | 'labels' | 'url'
> {
  return {
    url: task.url,
    status: task.status,
    ...(task.labels ? { labels: task.labels } : {}),
    assignees: task.assignees,
    priority: task.priority,
    dueDate: task.dueDate,
    syncedAt: new Date().toISOString()
  }
}

export function externalTask(
  task: RemoteTask,
  accountId: number,
  vendor: ExternalTask['vendor']
): ExternalTask {
  return {
    vendor,
    id: task.id,
    accountId,
    listId: task.listId,
    listIds: [task.listId],
    ...remoteFields(task),
    availability: 'assigned',
    notice: null,
    keptRoute: null,
    keptAssignment: assignment(task),
    touched: true,
    archived: false,
    lastEvent: null,
    postedPRs: [],
    writeError: null,
    confirmedDescription: task.description
  }
}
