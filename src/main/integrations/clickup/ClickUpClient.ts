import { z } from 'zod'
import { ClickUpError } from './ClickUpError.ts'
import type { ClickUpTaskOptions } from '../../../shared/integrations/clickup/metadata.ts'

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
interface TaskDiscovery {
  key: string
  listIndex: number
  page: number
  tasks: Map<string, DiscoveredTask>
}

export class ClickUpClient {
  private discovery: TaskDiscovery | null = null
  private windowStart = 0
  private requests = 0
  private remaining = 100
  retryAt = 0
  constructor(
    private readonly token: () => Promise<string>,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now
  ) {}

  async api<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
    suppliedToken?: string
  ): Promise<T> {
    const now = this.now()
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now
      this.requests = 0
      this.remaining = 100
    }
    if (now < this.retryAt || this.requests >= 60 || this.remaining <= 10) {
      this.retryAt = Math.max(this.retryAt, this.windowStart + 60_000)
      throw new ClickUpError(
        `ClickUp request budget is resting. Retry after ${new Date(this.retryAt).toLocaleTimeString()}.`
      )
    }
    this.requests++
    let response: Response
    try {
      response = await this.fetcher(`https://api.clickup.com/api/v2/${path}`, {
        method,
        headers: {
          Authorization: suppliedToken ?? (await this.token()),
          'Content-Type': 'application/json'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
        redirect: 'error'
      })
    } catch {
      throw new ClickUpError(
        'ClickUp could not be reached. Local work was preserved; refresh before retrying.',
        'pending'
      )
    }
    const remaining = response.headers.get('X-RateLimit-Remaining')
    if (remaining !== null && Number.isFinite(Number(remaining))) this.remaining = Number(remaining)
    if (response.status === 429) {
      const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000
      const retry = Number(response.headers.get('Retry-After')) * 1000
      this.retryAt = Math.max(
        now + 60_000,
        Number.isFinite(reset) ? reset : 0,
        now + (Number.isFinite(retry) ? retry : 0)
      )
      throw new ClickUpError(
        'ClickUp rate limit reached. Automatic refresh will slow down; manual refresh uses the same budget.'
      )
    }
    if (!response.ok)
      throw new ClickUpError(
        response.status === 401 || response.status === 403
          ? 'ClickUp access denied. Check the token and task permissions.'
          : `ClickUp request failed (${response.status}). Refresh before retrying.`
      )
    try {
      return schema.parse(await response.json())
    } catch {
      throw new ClickUpError('ClickUp returned unsupported task data. Local work was preserved.')
    }
  }

  async account(token?: string): Promise<{ id: number; name: string }> {
    const { user } = await this.api(
      'user',
      z.object({ user: z.object({ id: z.number().int().positive(), username: z.string() }) }),
      undefined,
      'GET',
      token
    )
    return { id: user.id, name: user.username }
  }
  async list(id: string): Promise<RemoteList> {
    const list = await this.api(`list/${id}`, remoteListSchema)
    if (list.id !== id || ['read', 'comment'].includes(list.permission_level ?? ''))
      throw new ClickUpError('ClickUp destination is mismatched or does not allow task editing.')
    if (!list.statuses.length)
      throw new ClickUpError('ClickUp destination has no available statuses.')
    return list
  }
  async task(id: string): Promise<RemoteTask> {
    const task = await this.api(
      `task/${encodeURIComponent(id)}?include_markdown_description=true`,
      remoteTaskSchema
    )
    if (task.id !== id) throw new ClickUpError('ClickUp returned a mismatched task identity.')
    return task
  }
  async taskOptions(taskId: string, listId: string): Promise<ClickUpTaskOptions> {
    const task = await this.task(taskId)
    const list = await this.list(listId)
    if (!task.team_id || !list.space)
      throw new ClickUpError(
        'ClickUp did not return the task Workspace and Space. Refresh before editing metadata.'
      )
    const { teams } = await this.api(
      'team',
      z.object({
        teams: z.array(
          z.object({
            id: z.string(),
            members: z.array(
              z.object({
                user: z.object({
                  id: z.number().int().positive(),
                  username: z.string().nullable(),
                  email: z.string().optional()
                })
              })
            )
          })
        )
      })
    )
    const workspace = teams.find(({ id }) => id === task.team_id)
    if (!workspace)
      throw new ClickUpError('The task Workspace is unavailable to this ClickUp account.')
    const space = await this.api(
      `space/${list.space.id}`,
      z.object({
        features: z.object({ multiple_assignees: z.object({ enabled: z.boolean() }) })
      })
    )
    return {
      statuses: list.statuses.map(({ status }) => status),
      members: workspace.members.map(({ user }) => ({
        id: user.id,
        name: user.username || user.email || String(user.id)
      })),
      multipleAssignees: space.features.multiple_assignees.enabled
    }
  }
  create(
    listId: string,
    input: { name: string; markdown_content: string; parent: string | null }
  ): Promise<RemoteTask> {
    return this.api(`list/${listId}/task`, remoteTaskSchema, { ...input, notify_all: false })
  }
  async markerMatches(listId: string, marker: string): Promise<RemoteTask[]> {
    const matches = new Map<string, RemoteTask>()
    for (const archived of [false, true]) {
      for (let page = 0; ; page++) {
        const query = new URLSearchParams({
          page: String(page),
          archived: String(archived),
          include_closed: 'true',
          subtasks: 'true',
          include_timl: 'true',
          include_markdown_description: 'true'
        })
        const result = await this.api(
          `list/${listId}/task?${query}`,
          z.object({ tasks: z.array(remoteTaskSchema), last_page: z.boolean().optional() })
        )
        for (const task of result.tasks)
          if (taskContent(task).description.split('\n').includes(marker)) matches.set(task.id, task)
        if (result.last_page === true || result.tasks.length < 100) break
      }
    }
    return [...matches.values()]
  }
  async assigned(listIds: string[], accountId: number): Promise<Map<string, DiscoveredTask>> {
    const key = JSON.stringify([accountId, listIds])
    if (this.discovery?.key !== key)
      this.discovery = { key, listIndex: 0, page: 0, tasks: new Map() }
    const progress = this.discovery
    try {
      while (progress.listIndex < listIds.length) {
        const listId = listIds[progress.listIndex]
        for (;;) {
          const query = new URLSearchParams({
            page: String(progress.page),
            'assignees[]': String(accountId),
            subtasks: 'true',
            include_closed: 'true',
            include_timl: 'true',
            include_markdown_description: 'true'
          })
          const result = await this.api(
            `list/${listId}/task?${query}`,
            z.object({ tasks: z.array(remoteTaskSchema), last_page: z.boolean().optional() })
          )
          for (const task of result.tasks) {
            const previous = progress.tasks.get(task.id)
            progress.tasks.set(task.id, {
              task,
              listIds: [...new Set([...(previous?.listIds ?? []), listId])]
            })
          }
          if (result.last_page === true || result.tasks.length < 100) {
            progress.listIndex++
            progress.page = 0
            break
          }
          progress.page++
        }
      }
      this.discovery = null
      return progress.tasks
    } catch (error) {
      if (this.retryAt <= this.now()) this.discovery = null
      throw error
    }
  }
  async update(
    id: string,
    body: {
      name?: string
      markdown_content?: string
      status?: string
      priority?: number | null
      due_date?: number | null
      due_date_time?: boolean
      assignees?: { add: number[]; rem: number[] }
      labels?: string[]
    }
  ): Promise<RemoteTask> {
    await this.api(`task/${encodeURIComponent(id)}`, z.unknown(), body, 'PUT')
    return this.task(id)
  }
  async addDependency(id: string, dependsOn: string): Promise<void> {
    await this.api(`task/${encodeURIComponent(id)}/dependency`, z.unknown(), {
      depends_on: dependsOn
    })
  }
  async postPR(id: string, url: string): Promise<void> {
    const text = `Cubit pull request: ${url}`
    await this.postOnce(id, text, text)
  }
  /** Posts `text` unless an existing comment already contains `marker`. */
  async postOnce(id: string, text: string, marker: string): Promise<void> {
    let cursor: { start: string; start_id: string } | undefined
    for (;;) {
      const query = cursor ? `?${new URLSearchParams(cursor)}` : ''
      const { comments } = await this.api(
        `task/${encodeURIComponent(id)}/comment${query}`,
        z.object({
          comments: z.array(
            z.object({ id: z.string(), date: z.string(), comment_text: z.string().optional() })
          )
        })
      )
      if (comments.some((comment) => comment.comment_text?.includes(marker))) return
      if (comments.length < 25) break
      const last = comments.at(-1)!
      if (cursor?.start_id === last.id)
        throw new ClickUpError(
          'ClickUp comment history did not advance. Retry before posting a PR link.'
        )
      cursor = { start: last.date, start_id: last.id }
    }
    await this.api(`task/${encodeURIComponent(id)}/comment`, z.unknown(), {
      comment_text: text,
      notify_all: false
    })
  }
}

export function taskContent(task: RemoteTask): { name: string; description: string } {
  return { name: task.name, description: task.markdown_description ?? task.description ?? '' }
}
