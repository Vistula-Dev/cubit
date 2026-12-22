import { z } from 'zod'
import { taskDate } from '../../../../shared/integrations/taskSources/date'
import {
  taskPriorityNumber,
  type TaskEdit
} from '../../../../shared/integrations/taskSources/metadata'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'

export type TaskItem = TaskSourceSnapshot['items'][number]
export const taskMetadataSchema = z.object({
  status: z.string(),
  priority: z.number().nullable(),
  assigneeIds: z.array(z.number()),
  dueDate: z.string(),
  labels: z.array(z.string())
})
export type TaskMetadata = z.infer<typeof taskMetadataSchema>
export interface TaskMetadataDraft {
  baseline: TaskEdit['baseline']
  initial: TaskMetadata
  value: TaskMetadata
}

export function taskMetadata(item: TaskItem): TaskMetadata {
  return {
    status: item.task.status,
    priority: taskPriorityNumber(item.task.priority),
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
