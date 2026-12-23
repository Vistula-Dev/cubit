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

function sameValues<T>(left: readonly T[], right: readonly T[]): boolean {
  const known = new Set(right)
  return left.length === right.length && left.every((value) => known.has(value))
}

/** The fields that differ, in the form in which an edit sends them. */
export function changedMetadata(
  value: TaskMetadata,
  initial: TaskMetadata
): Pick<TaskEdit, 'status' | 'labels' | 'priority' | 'assigneeIds' | 'dueDate'> {
  return {
    ...(value.status !== initial.status && { status: value.status }),
    ...(!sameValues(value.labels, initial.labels) && { labels: value.labels }),
    ...(value.priority !== initial.priority && { priority: value.priority }),
    ...(!sameValues(value.assigneeIds, initial.assigneeIds) && { assigneeIds: value.assigneeIds }),
    // ClickUp anchors dates without a time at 04:00 local time.
    ...(value.dueDate !== initial.dueDate && {
      dueDate: value.dueDate ? new Date(`${value.dueDate}T04:00:00`).getTime() : null
    })
  }
}

export function sameMetadata(left: TaskMetadata, right: TaskMetadata): boolean {
  return !Object.keys(changedMetadata(left, right)).length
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
