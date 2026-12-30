import { z } from 'zod'
import { GitHubClient, remoteRepositorySchema, type RemoteRepository } from './GitHubClient.ts'
import { TaskSourceError } from '../taskSources/TaskSourceError.ts'
import type {
  NewTask,
  RemoteList,
  RemoteTask,
  TaskSourceAccount,
  TaskSourceClient,
  TaskUpdate
} from '../taskSources/TaskSourceAdapter.ts'
import { GitHubError } from './GitHubError.ts'
import type { TaskEditOptions } from '../../../shared/integrations/taskSources/metadata.ts'
import type {
  IssueBrowserRequest,
  RemoteIssuePage
} from '../../../shared/integrations/github/issues.ts'

const userSchema = z.object({ id: z.number().int().positive(), login: z.string() })
const issueSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().min(1),
  body: z.string().nullable(),
  html_url: z.url(),
  state: z.enum(['open', 'closed']),
  assignees: z.array(userSchema),
  labels: z.array(z.object({ name: z.string() })),
  pull_request: z.unknown().optional()
})
type RemoteIssue = z.infer<typeof issueSchema>

export class GitHubIssuesClient implements TaskSourceClient {
  private readonly github: GitHubClient
  retryAt = 0
  private windowStart = 0
  private requests = 0
  constructor(github: GitHubClient) {
    this.github = github
  }

  /** Spends one request of the budget. */
  private async spend<T>(request: () => Promise<T>): Promise<T> {
    this.spendRequestBudget()
    return this.reported(request)
  }
  /** Reports a GitHub failure as a task source failure. */
  private async reported<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request()
    } catch (error) {
      if (!(error instanceof GitHubError)) throw error
      if (error.failure.retryAt) this.retryAt = error.failure.retryAt
      const message = error.failure.retryAt
        ? this.limitMessage()
        : error.kind === 'offline'
          ? 'GitHub could not be reached. Check the connection and retry.'
          : error.kind === 'failed'
            ? 'GitHub Issues request failed. Check repository access and retry.'
            : error.message
      throw new TaskSourceError(message, error.failure, {
        cause: error
      })
    }
  }
  private limitMessage(): string {
    return `GitHub Issues request budget is resting. Retry after ${new Date(this.retryAt).toLocaleTimeString()}.`
  }
  private spendRequestBudget(): void {
    const now = Date.now()
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now
      this.requests = 0
    }
    if (now < this.retryAt || this.requests >= 45) {
      this.retryAt = Math.max(this.retryAt, this.windowStart + 60_000)
      throw new TaskSourceError(this.limitMessage(), {
        reason: 'limit',
        sent: 'no',
        retryAt: this.retryAt
      })
    }
    this.requests++
  }
  private async api<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    method?: string
  ): Promise<T> {
    return this.spend(() => this.github.api(path, schema, body, method))
  }
  private parts(id: string): { repositoryId: string; number: string } {
    const match = /^(\d+)_(\d+)$/.exec(id)
    if (!match || Number(match[2]) < 1) throw new TaskSourceError('Invalid GitHub Issue identity.')
    return { repositoryId: match[1], number: match[2] }
  }
  private taskValue(repositoryId: string, issue: RemoteIssue): RemoteTask {
    if (issue.title.length > 200)
      throw new TaskSourceError(
        'This Issue title exceeds Cubit’s 200-character limit. Shorten it in GitHub before importing.'
      )
    if (issue.pull_request) throw new TaskSourceError('Select an Issue rather than a pull request.')
    return {
      id: `${repositoryId}_${issue.number}`,
      name: issue.title,
      listId: repositoryId,
      url: issue.html_url,
      description: issue.body ?? '',
      status: issue.state,
      assignees: issue.assignees.map(({ id, login }) => ({ id, name: login })),
      priority: null,
      dueDate: null,
      labels: issue.labels.map(({ name }) => name)
    }
  }
  private paginate<T>(path: string, schema: z.ZodType<T>): Promise<T[]> {
    return this.spend(() => this.github.paginate(path, schema))
  }
  async account(): Promise<TaskSourceAccount> {
    const account = await this.spend(() => this.github.account())
    return { id: account.id, name: account.login }
  }
  /** The account to show. Changes and execution ask GitHub CLI for the current one instead. */
  async recentAccount(): Promise<TaskSourceAccount> {
    const account = await this.reported(() => this.github.recentAccount())
    return { id: account.id, name: account.login }
  }
  /** Repository details, which only cost a request if they were not read moments ago. */
  private repository(id: string): Promise<RemoteRepository> {
    const path = `/repositories/${id}`
    return this.github.repository(path, () => this.api(path, remoteRepositorySchema))
  }
  async list(id: string): Promise<RemoteList> {
    if (!/^\d+$/.test(id)) throw new TaskSourceError('Invalid GitHub repository identity.')
    const repository = await this.repository(id)
    if (String(repository.id) !== id)
      throw new TaskSourceError('GitHub repository identity changed.')
    const labels = await this.paginate(
      `/repositories/${id}/labels?per_page=100`,
      z.object({ name: z.string() })
    )
    return {
      id,
      name: `${repository.owner.login}/${repository.name}`,
      mappingValues: labels.map(({ name }) => name)
    }
  }
  async task(id: string): Promise<RemoteTask> {
    const { repositoryId, number } = this.parts(id)
    const issue = await this.api(`/repositories/${repositoryId}/issues/${number}`, issueSchema)
    if (String(issue.number) !== number)
      throw new TaskSourceError('GitHub Issue identity changed.', {
        reason: 'moved',
        sent: 'unknown'
      })
    // Transfers redirect to a different repository; never silently retarget an association.
    const repository = await this.repository(repositoryId)
    const expected = `https://github.com/${repository.owner.login}/${repository.name}/issues/${number}`
    if (issue.html_url.toLowerCase() !== expected.toLowerCase())
      throw new TaskSourceError(
        'This Issue moved repositories. Review its association before continuing.',
        { reason: 'moved', sent: 'unknown' }
      )
    return this.taskValue(repositoryId, issue)
  }
  async taskOptions(_taskId: string, listId: string): Promise<TaskEditOptions> {
    const members = await this.paginate(
      `/repositories/${listId}/assignees?per_page=100`,
      userSchema
    )
    return {
      statuses: ['open', 'closed'],
      members: members.map(({ id, login }) => ({ id, name: login })),
      multipleAssignees: true
    }
  }
  async create(listId: string, input: NewTask): Promise<RemoteTask> {
    if (input.parentId) throw new TaskSourceError('Parent Issues are outside this integration.')
    return this.taskValue(
      listId,
      await this.api(`/repositories/${listId}/issues`, issueSchema, {
        title: input.name,
        body: input.description
      })
    )
  }
  async markerMatches(listId: string, marker: string): Promise<RemoteTask[]> {
    const issues = await this.paginate(
      `/repositories/${listId}/issues?state=all&per_page=100`,
      issueSchema
    )
    return issues
      .filter((issue) => !issue.pull_request && issue.body?.split('\n').includes(marker))
      .map((issue) => this.taskValue(listId, issue))
  }
  async update(task: RemoteTask, input: TaskUpdate): Promise<RemoteTask> {
    const { repositoryId, number } = this.parts(task.id)
    if (input.priority !== undefined || input.dueDate !== undefined)
      throw new TaskSourceError(
        'GitHub Issues have no task priority or due date in this integration.'
      )
    if (input.description && input.description.length > 65_000)
      throw new TaskSourceError(
        'Issue body exceeds 65000 characters. Shorten the reviewed content before uploading.'
      )
    // Undefined fields are left out of the request, so GitHub keeps their values.
    const body = {
      title: input.name,
      body: input.description,
      state: z.enum(['open', 'closed']).optional().parse(input.status),
      labels: input.labels,
      assignees: input.assigneeIds && (await this.logins(task, input.assigneeIds))
    }
    await this.api(`/repositories/${repositoryId}/issues/${number}`, issueSchema, body, 'PATCH')
    return this.task(task.id)
  }
  /** GitHub assigns by login. Current assignees may no longer be offered as members. */
  private async logins(task: RemoteTask, ids: number[]): Promise<string[]> {
    const { members } = await this.taskOptions(task.id, task.listId)
    const logins = new Map([...members, ...task.assignees].map(({ id, name }) => [id, name]))
    return [...new Set(ids)].map((id) => {
      const login = logins.get(id)
      if (!login)
        throw new TaskSourceError('Selected assignee is unavailable. Refresh before saving.')
      return login
    })
  }

  async browse(request: IssueBrowserRequest): Promise<RemoteIssuePage> {
    const repository = await this.repository(request.repositoryId)
    const account = request.mine ? await this.account() : null
    const query = [
      `repo:${repository.owner.login}/${repository.name}`,
      'is:issue',
      request.state === 'all' ? '' : `is:${request.state}`,
      account ? `assignee:${account.name}` : '',
      request.query
    ]
      .filter(Boolean)
      .join(' ')
    const params = new URLSearchParams({
      q: query,
      per_page: '30',
      page: String(request.page),
      sort: 'updated',
      order: 'desc'
    })
    const result = await this.api(
      `/search/issues?${params}`,
      z.object({
        total_count: z.number(),
        incomplete_results: z.boolean(),
        items: z.array(issueSchema)
      })
    )
    if (result.incomplete_results)
      throw new TaskSourceError(
        'GitHub returned incomplete search results. Narrow the search and retry.'
      )
    const expected =
      `https://github.com/${repository.owner.login}/${repository.name}/issues/`.toLowerCase()
    const issues = result.items
      .filter((issue) => !issue.pull_request && issue.html_url.toLowerCase().startsWith(expected))
      .map((issue) => ({
        id: `${request.repositoryId}_${issue.number}`,
        number: issue.number,
        title: issue.title,
        url: issue.html_url,
        state: issue.state
      }))
    return {
      issues,
      page: request.page,
      hasNext: request.page * 30 < Math.min(result.total_count, 1000)
    }
  }
}
