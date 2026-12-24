import type {
  GitHubPullRequestRequest,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import { userMessage } from '../../UserFacingError.ts'
import type { GitHubClient } from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubMerging } from './GitHubMerging.ts'
import type { GitHubPullRequests } from './GitHubPullRequests.ts'

const exclusiveActions: ReadonlySet<GitHubPullRequestRequest['action']> = new Set([
  'bind',
  'unbind',
  'linkPullRequest',
  'publish',
  'createPullRequest',
  'mergePullRequest',
  'setAutoMerge'
])

/** Answers the requests about the GitHub account, Project connections and pull requests. */
export class GitHubService {
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly pullRequests: GitHubPullRequests
  private readonly merging: GitHubMerging
  /** Called after every action that may have changed what the interface shows. */
  private readonly changed: () => void
  private changing = false

  constructor(
    client: GitHubClient,
    connection: GitHubConnection,
    pullRequests: GitHubPullRequests,
    merging: GitHubMerging,
    changed: () => void = () => {}
  ) {
    this.client = client
    this.connection = connection
    this.pullRequests = pullRequests
    this.merging = merging
    this.changed = changed
  }

  request<Request extends GitHubPullRequestRequest>(
    request: Request
  ): Promise<GitHubReply<Request['action']>>
  async request(request: GitHubPullRequestRequest): Promise<GitHubReply> {
    // Actions the user starts run one at a time; polling, including its sync, never waits for them.
    if (!exclusiveActions.has(request.action)) return this.answer(request)
    if (this.changing)
      return {
        ok: false,
        error: 'Another GitHub action is running. Wait for it to finish and retry.'
      }
    this.changing = true
    this.client.forget()
    try {
      return await this.answer(request)
    } finally {
      this.changing = false
      this.changed()
    }
  }

  private async answer(request: GitHubPullRequestRequest): Promise<GitHubReply> {
    const { connection, pullRequests } = this
    try {
      switch (request.action) {
        case 'account':
          return { ok: true, ...(await this.client.status()) }
        case 'project':
          return await connection.project(request.projectId)
        case 'repository':
          return await connection.repository(request)
        case 'bind':
          return await connection.bind(request)
        case 'unbind':
          return await connection.unbind(request.projectId)
        case 'syncProject':
          return await pullRequests.syncProject(request.projectId, this.changed)
        case 'syncWorkItem':
          return await pullRequests.sync(request)
        case 'pullRequests':
          return await pullRequests.list(request)
        case 'preview':
          return { ok: true, preview: await pullRequests.preview(request, request) }
        case 'linkPullRequest':
          return await pullRequests.link(request)
        case 'publish':
          return await pullRequests.publish(request)
        case 'createPullRequest':
          return await pullRequests.create(request)
        case 'mergePullRequest':
          return await this.merging.merge(request)
        case 'setAutoMerge':
          return await this.merging.setAutoMerge(request)
      }
    } catch (error) {
      return {
        ok: false,
        ...(error instanceof GitHubError && error.reviewRequired ? { reviewRequired: true } : {}),
        error: userMessage(error, 'GitHub integration operation failed. Refresh and retry.')
      }
    }
  }
}
