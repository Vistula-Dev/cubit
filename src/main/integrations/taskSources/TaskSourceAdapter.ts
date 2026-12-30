import type { TaskEditOptions } from '../../../shared/integrations/taskSources/metadata.ts'

/** A task of any tracker. Each client translates its own API into this shape. */
export interface RemoteTask {
  id: string
  listId: string
  url: string
  name: string
  description: string
  status: string
  assignees: { id: number; name: string }[]
  priority: string | null
  dueDate: string | null
  /** Absent for trackers without labels. */
  labels?: string[]
}
export interface RemoteList {
  id: string
  name: string
  /** What Cubit's stages can be mapped to: the statuses of a ClickUp List, the labels of a repository. */
  mappingValues: string[]
}
export interface DiscoveredTask {
  task: RemoteTask
  listIds: string[]
}
export interface NewTask {
  name: string
  description: string
  parentId: string | null
}
export interface TaskUpdate {
  name?: string
  description?: string
  status?: string
  priority?: number | null
  dueDate?: number | null
  assigneeIds?: number[]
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
  /** Changes the task as it was last read and answers with the result. */
  update(task: RemoteTask, update: TaskUpdate): Promise<RemoteTask>
  /** Finds the assigned tasks of Lists, for trackers whose Lists contain unlinked work. */
  assigned?(listIds: string[], accountId: number): Promise<Map<string, DiscoveredTask>>
  /** Comments a pull request link, for trackers that do not find it themselves. */
  postPR?(id: string, url: string): Promise<'posted' | 'existing'>
}

export interface TaskSourceCredentials {
  read(): Promise<{ account: TaskSourceAccount | null }>
  /** The secret to keep out of published content, or null if Cubit does not hold one. */
  token(): Promise<string | null>
}
