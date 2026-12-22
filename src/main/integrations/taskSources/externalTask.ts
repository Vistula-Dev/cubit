import type { WorkItemData } from '../../../shared/projects.ts'
import type { ExternalTask } from '../../../shared/integrations/taskSources/externalTask.ts'
import { taskContent, type RemoteTask } from './TaskSourceAdapter.ts'

/** A Work Item that is linked to an external task. */
export type LinkedItem = WorkItemData & { externalTask: ExternalTask }

export function remoteFields(
  task: RemoteTask
): Pick<ExternalTask, 'status' | 'assignees' | 'priority' | 'dueDate' | 'syncedAt' | 'labels'> {
  return {
    status: task.status.status,
    ...(task.labels ? { labels: task.labels } : {}),
    assignees: task.assignees.map(({ id, username }) => ({ id, name: username ?? String(id) })),
    priority: task.priority?.priority ?? null,
    dueDate: task.due_date ?? null,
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
    listId: task.list.id,
    listIds: [task.list.id],
    url: task.url ?? `https://app.clickup.com/t/${task.id}`,
    ...remoteFields(task),
    availability: 'assigned',
    notice: null,
    keptRoute: null,
    keptAssignment: task.assignees
      .map(({ id }) => id)
      .sort((a, b) => a - b)
      .join(','),
    touched: true,
    archived: false,
    lastEvent: null,
    postedPRs: [],
    writeError: null,
    confirmedDescription: taskContent(task).description
  }
}
