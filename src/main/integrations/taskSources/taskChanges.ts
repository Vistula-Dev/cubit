import { taskDate } from '../../../shared/integrations/taskSources/date.ts'
import { taskPriorities, type TaskEdit } from '../../../shared/integrations/taskSources/metadata.ts'
import { taskContent, type RemoteTask, type TaskUpdate } from './TaskSourceAdapter.ts'

/** One field that an edit changes. Values are text, so that every field compares the same way. */
export interface TaskChange {
  field: 'name' | 'description' | 'status' | 'priority' | 'dueDate' | 'assignees' | 'labels'
  baseline: string
  desired: string
  read: (task: RemoteTask) => string
  body: TaskUpdate
}

function setOf(values: (string | number)[] | undefined): string {
  return JSON.stringify([...new Set(values)].sort())
}

/** The fields whose reviewed value differs from the one the review started from. */
export function taskChanges(command: TaskEdit, remote: RemoteTask): TaskChange[] {
  const { baseline } = command
  const remoteIds = remote.assignees.map(({ id }) => id)
  const changes: TaskChange[] = [
    {
      field: 'name',
      baseline: baseline.name,
      desired: command.name,
      read: (task) => task.name,
      body: { name: command.name }
    },
    {
      field: 'description',
      baseline: baseline.description,
      desired: command.description,
      read: (task) => taskContent(task).description,
      body: { markdown_content: command.description }
    }
  ]
  if (command.status !== undefined)
    changes.push({
      field: 'status',
      baseline: baseline.status,
      desired: command.status,
      read: (task) => task.status.status,
      body: { status: command.status }
    })
  if (command.priority !== undefined)
    changes.push({
      field: 'priority',
      baseline: baseline.priority ?? '',
      desired: command.priority === null ? '' : taskPriorities[command.priority - 1],
      read: (task) => task.priority?.priority ?? '',
      body: { priority: command.priority }
    })
  if (command.dueDate !== undefined)
    changes.push({
      field: 'dueDate',
      baseline: taskDate(baseline.dueDate),
      desired: taskDate(command.dueDate),
      read: (task) => taskDate(task.due_date),
      body: { due_date: command.dueDate, due_date_time: false }
    })
  if (command.assigneeIds !== undefined) {
    const { assigneeIds } = command
    changes.push({
      field: 'assignees',
      baseline: setOf(baseline.assigneeIds),
      desired: setOf(assigneeIds),
      read: (task) => setOf(task.assignees.map(({ id }) => id)),
      body: {
        assignees: {
          add: assigneeIds.filter((id) => !remoteIds.includes(id)),
          rem: remoteIds.filter((id) => !assigneeIds.includes(id))
        }
      }
    })
  }
  if (command.labels !== undefined)
    changes.push({
      field: 'labels',
      baseline: setOf(baseline.labels),
      desired: setOf(command.labels),
      read: (task) => setOf(task.labels),
      body: { labels: command.labels }
    })
  return changes.filter((change) => change.baseline !== change.desired)
}
