import type { ExternalTask } from '../../../shared/taskSources.ts'
import { taskContent, type RemoteTask } from './ClickUpClient.ts'

export function remoteFields(
  task: RemoteTask
): Pick<ExternalTask, 'status' | 'assignees' | 'priority' | 'dueDate' | 'syncedAt'> {
  return {
    status: task.status.status,
    assignees: task.assignees.map(({ id, username }) => ({ id, name: username ?? String(id) })),
    priority: task.priority?.priority ?? null,
    dueDate: task.due_date ?? null,
    syncedAt: new Date().toISOString()
  }
}

export function externalTask(task: RemoteTask, accountId: number): ExternalTask {
  return {
    vendor: 'clickup',
    id: task.id,
    accountId,
    listId: task.list.id,
    listIds: [task.list.id],
    url: `https://app.clickup.com/t/${task.id}`,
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
