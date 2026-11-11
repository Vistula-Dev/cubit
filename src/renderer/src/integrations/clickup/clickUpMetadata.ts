import { clickUpDate } from '../../../../shared/integrations/clickup/date'
import {
  clickUpPriorities,
  type ClickUpEdit
} from '../../../../shared/integrations/clickup/metadata'
import type { ClickUpSnapshot } from './useClickUp'

export type ClickUpTaskItem = ClickUpSnapshot['items'][number]
export interface ClickUpMetadata {
  status: string
  priority: number | null
  assigneeIds: number[]
  dueDate: string
  labels: string[]
}
export interface ClickUpMetadataDraft {
  baseline: ClickUpEdit['baseline']
  initial: ClickUpMetadata
  value: ClickUpMetadata
}

export function taskMetadata(item: ClickUpTaskItem): ClickUpMetadata {
  const index = clickUpPriorities.indexOf(item.task.priority as (typeof clickUpPriorities)[number])
  return {
    status: item.task.status,
    priority: index < 0 ? null : index + 1,
    assigneeIds: item.task.assignees.map(({ id }) => id),
    dueDate: clickUpDate(item.task.dueDate),
    labels: item.task.labels ?? []
  }
}

export function sameMetadata(left: ClickUpMetadata, right: ClickUpMetadata): boolean {
  return (
    JSON.stringify([...left.labels].sort()) === JSON.stringify([...right.labels].sort()) &&
    left.status === right.status &&
    left.priority === right.priority &&
    left.dueDate === right.dueDate &&
    JSON.stringify([...left.assigneeIds].sort((a, b) => a - b)) ===
      JSON.stringify([...right.assigneeIds].sort((a, b) => a - b))
  )
}

export function metadataDraft(item: ClickUpTaskItem): ClickUpMetadataDraft {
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
