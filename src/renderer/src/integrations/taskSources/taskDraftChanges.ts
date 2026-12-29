import {
  taskPriorities,
  type TaskEdit,
  type TaskEditOptions
} from '../../../../shared/integrations/taskSources/metadata'
import { taskDate } from '../../../../shared/integrations/taskSources/date'

export interface TaskDraftChange {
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
  function add(label: string, oldValue: string, newValue: string): void {
    changes.push({ label, oldValue: oldValue || 'None', newValue: newValue || 'None' })
  }
  if (edit.name !== before.name) add('Title', before.name, edit.name)
  if (edit.description !== before.description)
    add('Description', before.description, edit.description)
  if (edit.status !== undefined && edit.status !== before.status)
    add('Business status', before.status, edit.status)
  if (edit.priority !== undefined)
    add('Priority', before.priority ?? '', edit.priority ? taskPriorities[edit.priority - 1] : '')
  if (edit.assigneeIds !== undefined)
    add('Assignees', people(before.assigneeIds), people(edit.assigneeIds))
  if (edit.labels !== undefined)
    add('Labels', before.labels?.join(', ') ?? '', edit.labels.join(', '))
  if (edit.dueDate !== undefined)
    add('Due date', taskDate(before.dueDate ?? null), taskDate(edit.dueDate))
  return changes
}
