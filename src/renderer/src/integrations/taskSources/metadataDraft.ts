import { taskDate } from '../../../../shared/integrations/taskSources/date'
import { taskPriorities, type TaskEdit } from '../../../../shared/integrations/taskSources/metadata'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'

export type TaskItem = TaskSourceSnapshot['items'][number]
export interface TaskMetadata {
  status: string
  priority: number | null
  assigneeIds: number[]
  dueDate: string
  labels: string[]
}
export interface TaskMetadataDraft {
  baseline: TaskEdit['baseline']
  initial: TaskMetadata
  value: TaskMetadata
}

export function taskMetadata(item: TaskItem): TaskMetadata {
  const index = taskPriorities.indexOf(item.task.priority as (typeof taskPriorities)[number])
  return {
    status: item.task.status,
    priority: index < 0 ? null : index + 1,
    assigneeIds: item.task.assignees.map(({ id }) => id),
    dueDate: taskDate(item.task.dueDate),
    labels: item.task.labels ?? []
  }
}

export function sameMetadata(left: TaskMetadata, right: TaskMetadata): boolean {
  return (
    JSON.stringify([...left.labels].sort()) === JSON.stringify([...right.labels].sort()) &&
    left.status === right.status &&
    left.priority === right.priority &&
    left.dueDate === right.dueDate &&
    JSON.stringify([...left.assigneeIds].sort((a, b) => a - b)) ===
      JSON.stringify([...right.assigneeIds].sort((a, b) => a - b))
  )
}

export function metadataDraft(item: TaskItem): TaskMetadataDraft {
  const value = taskMetadata(item)
  return {
    baseline: {
      name: item.name,
      description: item.description,
      status: item.task.status,
      priority: item.task.priority,
      assigneeIds: value.assigneeIds,
      dueDate: item.task.dueDate,
      labels: item.task.labels
    },
    initial: value,
    value
  }
}
