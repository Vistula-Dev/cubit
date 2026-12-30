import {
  taskFieldLabels,
  taskPriorities,
  type TaskEdit,
  type TaskEditOptions
} from '../../../../shared/integrations/taskSources/metadata'
import { taskDate } from '../../../../shared/integrations/taskSources/date'

export interface TaskDraftChange {
  field: keyof typeof taskFieldLabels
  label: string
  oldValue: string
  newValue: string
}

type Changes = Omit<TaskEdit, 'action' | 'workItemId' | 'association'>

export function taskDraftChanges(
  edit: Changes,
  members: TaskEditOptions['members']
): TaskDraftChange[] {
  const before = edit.baseline
  const names = new Map(members.map(({ id, name }) => [id, name]))
  const people = (ids: number[] = []): string =>
    ids.map((id) => names.get(id) || 'Unknown member').join(', ')
  const changes: TaskDraftChange[] = []
  function add(field: TaskDraftChange['field'], oldValue: string, newValue: string): void {
    changes.push({
      field,
      label: taskFieldLabels[field],
      oldValue: oldValue || 'None',
      newValue: newValue || 'None'
    })
  }
  if (edit.name !== before.name) add('name', before.name, edit.name)
  if (edit.description !== before.description)
    add('description', before.description, edit.description)
  if (edit.status !== undefined && edit.status !== before.status)
    add('status', before.status, edit.status)
  if (edit.priority !== undefined)
    add('priority', before.priority ?? '', edit.priority ? taskPriorities[edit.priority - 1] : '')
  if (edit.assigneeIds !== undefined)
    add('assigneeIds', people(before.assigneeIds), people(edit.assigneeIds))
  if (edit.labels !== undefined)
    add('labels', before.labels?.join(', ') ?? '', edit.labels.join(', '))
  if (edit.dueDate !== undefined)
    add('dueDate', taskDate(before.dueDate ?? null), taskDate(edit.dueDate))
  return changes
}
