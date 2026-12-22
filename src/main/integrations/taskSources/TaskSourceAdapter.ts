import { z } from 'zod'
import type { TaskEditOptions } from '../../../shared/integrations/taskSources/metadata.ts'

export const remoteTaskSchema = z.object({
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
  labels: z.array(z.string()).optional(),
  dependencies: z.array(z.object({ task_id: z.string(), depends_on: z.string() })).optional()
})
export type RemoteTask = z.infer<typeof remoteTaskSchema>
export const remoteListSchema = z.object({
  id: z.string().regex(/^\d+$/),
  name: z.string(),
  permission_level: z.string().optional(),
  statuses: z.array(z.object({ status: z.string() })),
  space: z.object({ id: z.string() }).optional()
})
export type RemoteList = z.infer<typeof remoteListSchema>
export interface DiscoveredTask {
  task: RemoteTask
  listIds: string[]
}
export interface NewTask {
  name: string
  markdown_content: string
  parent: string | null
}
export interface TaskUpdate {
  name?: string
  markdown_content?: string
  status?: string
  priority?: number | null
  due_date?: number | null
  due_date_time?: boolean
  assignees?: { add: number[]; rem: number[] }
  labels?: string[]
}
export interface TaskSourceAccount {
  id: number
  name: string
}

/** The remote side of a task source. */
export interface TaskSourceClient {
  /** When the request budget allows new requests, in epoch milliseconds. */
  readonly retryAt: number
  account(): Promise<TaskSourceAccount>
  list(id: string): Promise<RemoteList>
  task(id: string): Promise<RemoteTask>
  taskOptions(taskId: string, listId: string): Promise<TaskEditOptions>
  create(listId: string, input: NewTask): Promise<RemoteTask>
  markerMatches(listId: string, marker: string): Promise<RemoteTask[]>
  assigned(listIds: string[], accountId: number): Promise<Map<string, DiscoveredTask>>
  update(id: string, body: TaskUpdate): Promise<RemoteTask>
  postPR(id: string, url: string): Promise<void>
}

export interface TaskSourceCredentials {
  read(): Promise<{ account: TaskSourceAccount | null }>
  /** The secret to keep out of published content, or null if Cubit does not hold one. */
  token(): Promise<string | null>
}

export function taskContent(task: RemoteTask): { name: string; description: string } {
  return { name: task.name, description: task.markdown_description ?? task.description ?? '' }
}
