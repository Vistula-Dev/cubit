import { z } from 'zod'
import { GitHubClient, remoteRepositorySchema } from './GitHubClient.ts'
import { ClickUpError } from '../clickup/ClickUpError.ts'
import type { TaskSourceClient } from '../clickup/TaskSourceAdapter.ts'
import type { RemoteTask, RemoteList, DiscoveredTask } from '../clickup/ClickUpClient.ts'
import type { ClickUpTaskOptions } from '../../../shared/integrations/clickup/metadata.ts'
import type { IssueBrowserRequest } from '../../../shared/integrations/github/issues.ts'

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
  retryAt = 0
  private windowStart = 0
  private requests = 0
  constructor(private readonly github: GitHubClient) {}

  private budget(): void {
    const now = Date.now()
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now
      this.requests = 0
    }
    if (now < this.retryAt || this.requests >= 45) {
      this.retryAt = Math.max(this.retryAt, this.windowStart + 60_000)
      throw new ClickUpError(
        'GitHub Issues request budget is resting. Retry in a minute.',
        'pending'
      )
    }
    this.requests++
  }
  private async api<T>(
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
    method?: string
  ): Promise<T> {
    this.budget()
    return this.github.api(path, schema, body, method)
  }
  private parts(id: string): { repositoryId: string; number: string } {
    const match = /^(\d+)_(\d+)$/.exec(id)
    if (!match || Number(match[2]) < 1) throw new ClickUpError('Invalid GitHub Issue identity.')
    return { repositoryId: match[1], number: match[2] }
  }
  private taskValue(repositoryId: string, issue: RemoteIssue): RemoteTask {
    if (issue.title.length > 200)
      throw new ClickUpError(
        'This Issue title exceeds Cubit?s 200-character limit. Shorten it in GitHub before importing.'
      )
    if (issue.pull_request) throw new ClickUpError('Select an Issue rather than a pull request.')
    return {
      id: `${repositoryId}_${issue.number}`,
      name: issue.title,
      markdown_description: issue.body ?? '',
      status: { status: issue.state },
      assignees: issue.assignees.map(({ id, login }) => ({ id, username: login })),
      list: { id: repositoryId },
      url: issue.html_url,
      labels: issue.labels.map(({ name }) => name)
    }
  }
  async account(): Promise<{ id: number; name: string }> {
    this.budget()
    const account = await this.github.account()
    return { id: account.id, name: account.login }
  }
  async list(id: string): Promise<RemoteList> {
    if (!/^\d+$/.test(id)) throw new ClickUpError('Invalid GitHub repository identity.')
    const repository = await this.api(`/repositories/${id}`, remoteRepositorySchema)
    if (String(repository.id) !== id) throw new ClickUpError('GitHub repository identity changed.')
    this.budget()
    const labels = await this.github.paginate(
      `/repositories/${id}/labels?per_page=100`,
      z.object({ name: z.string() })
    )
    return {
      id,
      name: `${repository.owner.login}/${repository.name}`,
      statuses: labels.map(({ name }) => ({ status: name }))
    }
  }
  async task(id: string): Promise<RemoteTask> {
    const { repositoryId, number } = this.parts(id)
    const issue = await this.api(`/repositories/${repositoryId}/issues/${number}`, issueSchema)
    if (String(issue.number) !== number) throw new ClickUpError('GitHub Issue identity changed.')
    // Transfers redirect to a different repository; never silently retarget an association.
    const repository = await this.api(`/repositories/${repositoryId}`, remoteRepositorySchema)
    const expected = `https://github.com/${repository.owner.login}/${repository.name}/issues/${number}`
    if (issue.html_url.toLowerCase() !== expected.toLowerCase())
      throw new ClickUpError(
        'This Issue moved repositories. Review its association before continuing.'
      )
    return this.taskValue(repositoryId, issue)
  }
  async taskOptions(_taskId: string, listId: string): Promise<ClickUpTaskOptions> {
    this.budget()
    const members = await this.github.paginate(
      `/repositories/${listId}/assignees?per_page=100`,
      userSchema
    )
    return {
      statuses: ['open', 'closed'],
      members: members.map(({ id, login }) => ({ id, name: login })),
      multipleAssignees: true
    }
  }
  async create(
    listId: string,
    input: { name: string; markdown_content: string; parent: string | null }
  ): Promise<RemoteTask> {
    if (input.parent) throw new ClickUpError('Parent Issues are outside this integration.')
    return this.taskValue(
      listId,
      await this.api(`/repositories/${listId}/issues`, issueSchema, {
        title: input.name,
        body: input.markdown_content
      })
    )
  }
  async markerMatches(listId: string, marker: string): Promise<RemoteTask[]> {
    this.budget()
    const issues = await this.github.paginate(
      `/repositories/${listId}/issues?state=all&per_page=100`,
      issueSchema
    )
    return issues
      .filter((issue) => !issue.pull_request && issue.body?.split('\n').includes(marker))
      .map((issue) => this.taskValue(listId, issue))
  }
  async assigned(): Promise<Map<string, DiscoveredTask>> {
    // Refresh reads linked Issues individually; it never discovers or imports unreviewed work.
    return new Map()
  }
  async update(id: string, input: Parameters<TaskSourceClient['update']>[1]): Promise<RemoteTask> {
    const { repositoryId, number } = this.parts(id)
    if (input.priority !== undefined || input.due_date !== undefined)
      throw new ClickUpError('GitHub Issues have no task priority or due date in this integration.')
    const body: {
      title?: string
      body?: string
      state?: string
      labels?: string[]
      assignees?: string[]
    } = {}
    if (input.markdown_content && input.markdown_content.length > 65_000)
      throw new ClickUpError(
        'Issue body exceeds 65000 characters. Shorten the reviewed content before uploading.'
      )
    if (input.name !== undefined) body.title = input.name
    if (input.markdown_content !== undefined) body.body = input.markdown_content
    if (input.status !== undefined) body.state = z.enum(['open', 'closed']).parse(input.status)
    if (input.labels !== undefined) body.labels = input.labels
    if (input.assignees) {
      const current = await this.task(id)
      const options = await this.taskOptions(id, repositoryId)
      const members = new Map(
        [
          ...options.members,
          ...current.assignees.map(({ id, username }) => ({ id, name: username! }))
        ].map((member) => [member.id, member.name])
      )
      const ids = [
        ...new Set([
          ...current.assignees
            .map(({ id }) => id)
            .filter((id) => !input.assignees!.rem.includes(id)),
          ...input.assignees.add
        ])
      ]
      body.assignees = ids.map((id) => {
        const login = members.get(id)
        if (!login)
          throw new ClickUpError('Selected assignee is unavailable. Refresh before saving.')
        return login
      })
    }
    await this.api(`/repositories/${repositoryId}/issues/${number}`, issueSchema, body, 'PATCH')
    return this.task(id)
  }
  async postPR(): Promise<void> {
    throw new ClickUpError('Use the editable closing reference in the PR description.')
  }

  async browse(request: IssueBrowserRequest): Promise<{
    issues: { id: string; number: number; title: string; url: string; state: 'open' | 'closed' }[]
    page: number
    hasNext: boolean
  }> {
    const repository = await this.api(
      `/repositories/${request.repositoryId}`,
      remoteRepositorySchema
    )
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
      throw new ClickUpError(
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
