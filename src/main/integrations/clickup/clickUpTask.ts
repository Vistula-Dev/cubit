import { z } from 'zod'
import type { RemoteList, RemoteTask, TaskUpdate } from '../taskSources/TaskSourceAdapter.ts'

/** A task as ClickUp's API returns it. */
export const clickUpTaskSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(100_000).optional(),
  markdown_description: z.string().max(100_000).optional(),
  status: z.object({ status: z.string() }),
  assignees: z.array(z.object({ id: z.number(), username: z.string().nullable().optional() })),
  priority: z.object({ priority: z.string() }).nullable().optional(),
  due_date: z.string().nullable().optional(),
  list: z.object({ id: z.string() }),
  team_id: z.string().optional(),
  url: z.url().optional(),
  dependencies: z.array(z.object({ task_id: z.string(), depends_on: z.string() })).optional()
})
export type ClickUpTask = z.infer<typeof clickUpTaskSchema>

export const clickUpListSchema = z.object({
  id: z.string().regex(/^\d+$/),
  name: z.string(),
  permission_level: z.string().optional(),
  statuses: z.array(z.object({ status: z.string() })),
  space: z.object({ id: z.string() }).optional()
})
export type ClickUpList = z.infer<typeof clickUpListSchema>

export function remoteTask(task: ClickUpTask): RemoteTask {
  return {
    id: task.id,
    listId: task.list.id,
    url: task.url ?? `https://app.clickup.com/t/${task.id}`,
    name: task.name,
    description: task.markdown_description ?? task.description ?? '',
    status: task.status.status,
    assignees: task.assignees.map(({ id, username }) => ({ id, name: username ?? String(id) })),
    priority: task.priority?.priority ?? null,
    dueDate: task.due_date ?? null
  }
}

export function remoteList(list: ClickUpList): RemoteList {
  return {
    id: list.id,
    name: list.name,
    mappingValues: list.statuses.map(({ status }) => status)
  }
}

/** The request body that applies an update. ClickUp takes assignees as a difference. */
export function clickUpUpdate(task: RemoteTask, update: TaskUpdate): Record<string, unknown> {
  const { description, dueDate, assigneeIds, name, status, priority } = update
  const current = task.assignees.map(({ id }) => id)
  return {
    name,
    markdown_content: description,
    status,
    priority,
    ...(dueDate === undefined ? {} : { due_date: dueDate, due_date_time: false }),
    ...(assigneeIds && {
      assignees: {
        add: assigneeIds.filter((id) => !current.includes(id)),
        rem: current.filter((id) => !assigneeIds.includes(id))
      }
    })
  }
}
