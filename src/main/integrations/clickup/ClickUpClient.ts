import { z } from 'zod'
import { errorCode } from '../../errorCode.ts'
import { httpFailure, TaskSourceError } from '../taskSources/TaskSourceError.ts'
import type {
  DiscoveredTask,
  NewTask,
  RemoteList,
  RemoteTask,
  TaskSourceClient,
  TaskUpdate
} from '../taskSources/TaskSourceAdapter.ts'
import {
  clickUpListSchema,
  clickUpTaskSchema,
  clickUpUpdate,
  remoteList,
  remoteTask,
  type ClickUpList,
  type ClickUpTask
} from './clickUpTask.ts'
import type { TaskEditOptions } from '../../../shared/integrations/taskSources/metadata.ts'

interface TaskDiscovery {
  key: string
  listIndex: number
  page: number
  tasks: Map<string, DiscoveredTask>
}

export class ClickUpClient implements TaskSourceClient {
  private readonly token: () => Promise<string>
  private readonly fetcher: typeof fetch
  private readonly now: () => number
  private discovery: TaskDiscovery | null = null
  private windowStart = 0
  private requests = 0
  private remaining = 100
  retryAt = 0
  constructor(
    token: () => Promise<string>,
    // Reads the global at each call, which is where end-to-end tests stand in for ClickUp.
    fetcher: typeof fetch = (input, init) => fetch(input, init),
    now: () => number = Date.now
  ) {
    this.token = token
    this.fetcher = fetcher
    this.now = now
  }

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
      throw new TaskSourceError(
        `ClickUp request budget is resting. Retry after ${new Date(this.retryAt).toLocaleTimeString()}.`,
        { reason: 'limit', sent: 'no', retryAt: this.retryAt }
      )
    }
    const token = suppliedToken ?? (await this.token())
    if (!token)
      throw new TaskSourceError('Connect ClickUp in Settings → Integrations first.', {
        reason: 'signedOut',
        sent: 'no'
      })
    const content = body === undefined ? undefined : JSON.stringify(body)
    if (token && content?.includes(token))
      throw new TaskSourceError('Remove the connected credential from the content first.')
    this.requests++
    let response: Response
    try {
      response = await this.fetcher(`https://api.clickup.com/api/v2/${path}`, {
        method,
        headers: {
          Authorization: token,
          'Content-Type': 'application/json'
        },
        body: content,
        signal: AbortSignal.timeout(20_000),
        redirect: 'error'
      })
    } catch (error) {
      const code = errorCode(error instanceof Error ? error.cause : undefined) ?? errorCode(error)
      const unsent = [
        'ECONNREFUSED',
        'ENOTFOUND',
        'EAI_AGAIN',
        'ENETUNREACH',
        'EHOSTUNREACH'
      ].includes(String(code))
      throw new TaskSourceError(
        'ClickUp could not be reached. Local work was preserved; refresh before retrying.',
        { reason: 'offline', sent: unsent ? 'no' : 'unknown' },
        { cause: error }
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
      throw new TaskSourceError(
        'ClickUp rate limit reached. Automatic refresh will slow down; manual refresh uses the same budget.',
        { ...httpFailure(response.status), retryAt: this.retryAt }
      )
    }
    if (!response.ok)
      throw new TaskSourceError(
        response.status === 401 || response.status === 403
          ? 'ClickUp access denied. Check the token and task permissions.'
          : `ClickUp request failed (${response.status}). Refresh before retrying.`,
        httpFailure(response.status)
      )
    try {
      return schema.parse(await response.json())
    } catch (error) {
      throw new TaskSourceError(
        'ClickUp returned unsupported task data. Local work was preserved.',
        { reason: 'unreadable', sent: 'unknown' },
        { cause: error }
      )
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
  private async readList(id: string): Promise<ClickUpList> {
    const list = await this.api(`list/${id}`, clickUpListSchema)
    if (list.id !== id || ['read', 'comment'].includes(list.permission_level ?? ''))
      throw new TaskSourceError('ClickUp destination is mismatched or does not allow task editing.')
    if (!list.statuses.length)
      throw new TaskSourceError('ClickUp destination has no available statuses.')
    return list
  }
  async list(id: string): Promise<RemoteList> {
    return remoteList(await this.readList(id))
  }
  private async readTask(id: string): Promise<ClickUpTask> {
    const task = await this.api(
      `task/${encodeURIComponent(id)}?include_markdown_description=true`,
      clickUpTaskSchema
    )
    if (task.id !== id) throw new TaskSourceError('ClickUp returned a mismatched task identity.')
    return task
  }
  async task(id: string): Promise<RemoteTask> {
    return remoteTask(await this.readTask(id))
  }
  async taskOptions(taskId: string, listId: string): Promise<TaskEditOptions> {
    const task = await this.readTask(taskId)
    const list = await this.readList(listId)
    if (!task.team_id || !list.space)
      throw new TaskSourceError(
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
      throw new TaskSourceError('The task Workspace is unavailable to this ClickUp account.')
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
  async create(listId: string, input: NewTask): Promise<RemoteTask> {
    return remoteTask(
      await this.api(`list/${listId}/task`, clickUpTaskSchema, {
        name: input.name,
        markdown_content: input.description,
        parent: input.parentId,
        notify_all: false
      })
    )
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
          z.object({ tasks: z.array(clickUpTaskSchema), last_page: z.boolean().optional() })
        )
        for (const task of result.tasks.map(remoteTask))
          if (task.description.split('\n').includes(marker)) matches.set(task.id, task)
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
            z.object({ tasks: z.array(clickUpTaskSchema), last_page: z.boolean().optional() })
          )
          for (const task of result.tasks.map(remoteTask)) {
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
  async update(task: RemoteTask, update: TaskUpdate): Promise<RemoteTask> {
    await this.api(
      `task/${encodeURIComponent(task.id)}`,
      z.unknown(),
      clickUpUpdate(task, update),
      'PUT'
    )
    return this.task(task.id)
  }
  /** The ids of the tasks this one waits for. */
  async dependencies(id: string): Promise<string[]> {
    const { dependencies = [] } = await this.readTask(id)
    return dependencies.filter((link) => link.task_id === id).map((link) => link.depends_on)
  }
  async addDependency(id: string, dependsOn: string): Promise<void> {
    await this.api(`task/${encodeURIComponent(id)}/dependency`, z.unknown(), {
      depends_on: dependsOn
    })
  }
  async postPR(id: string, url: string): Promise<'posted' | 'existing'> {
    const text = `Cubit pull request: ${url}`
    return this.postOnce(id, text, text)
  }
  /** Posts `text` unless an existing comment already contains `marker`. */
  async postOnce(id: string, text: string, marker: string): Promise<'posted' | 'existing'> {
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
      ).catch((error: unknown) => {
        if (error instanceof TaskSourceError && error.sent === 'unknown') {
          throw new TaskSourceError(
            error.message,
            { reason: error.reason, sent: 'no', retryAt: error.retryAt },
            { cause: error }
          )
        }
        throw error
      })
      if (comments.some((comment) => comment.comment_text?.includes(marker))) return 'existing'
      if (comments.length < 25) break
      const last = comments.at(-1)!
      if (cursor?.start_id === last.id)
        throw new TaskSourceError(
          'ClickUp comment history did not advance. Retry before posting a PR link.'
        )
      cursor = { start: last.date, start_id: last.id }
    }
    await this.api(`task/${encodeURIComponent(id)}/comment`, z.unknown(), {
      comment_text: text,
      notify_all: false
    })
    return 'posted'
  }
}
