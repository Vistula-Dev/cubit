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
import type { PullRequestProblems } from './pullRequestProblems.ts'

/** Actions the user starts, described for whoever has to wait for them. */
const startedActions: Partial<Record<GitHubPullRequestRequest['action'], string>> = {
  bind: 'Connecting a repository',
  unbind: 'Disconnecting the repository',
  linkPullRequest: 'Linking a pull request',
  publish: 'Pushing a branch',
  retryPush: 'Pushing a branch',
  createPullRequest: 'Creating a pull request',
  mergePullRequest: 'Merging a pull request',
  setAutoMerge: 'Changing auto-merge'
}

interface StartedAction {
  description: string
  isPush: boolean
  projectId: string
}

function startedAction(request: GitHubPullRequestRequest): StartedAction | null {
  const description = startedActions[request.action]
  if (!description || !('projectId' in request)) return null
  const isPush = request.action === 'publish' || request.action === 'retryPush'
  return { description, isPush, projectId: request.projectId }
}

/** Answers the requests about the GitHub account, Project connections and pull requests. */
export class GitHubService {
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly pullRequests: GitHubPullRequests
  private readonly merging: GitHubMerging
  private readonly problems: PullRequestProblems
  /** Called after every action that may have changed what the interface shows. */
  private readonly changed: () => void
  private readonly projectName: (id: string) => string | undefined
  private readonly started = new Set<StartedAction>()

  constructor(
    client: GitHubClient,
    connection: GitHubConnection,
    pullRequests: GitHubPullRequests,
    merging: GitHubMerging,
    problems: PullRequestProblems,
    changed: () => void = () => {},
    projectName: (id: string) => string | undefined = () => undefined
  ) {
    this.client = client
    this.connection = connection
    this.pullRequests = pullRequests
    this.merging = merging
    this.problems = problems
    this.changed = changed
    this.projectName = projectName
  }

  request<Request extends GitHubPullRequestRequest>(
    request: Request
  ): Promise<GitHubReply<Request['action']>>
  async request(request: GitHubPullRequestRequest): Promise<GitHubReply> {
    // Actions the user starts run one at a time; polling, including its sync, never waits for them.
    const action = startedAction(request)
    if (!action) return this.answer(request)
    // Pushes only wait for a push of the same Work Item, which `BranchPushes` takes care of.
    const blocker = [...this.started].find(({ isPush }) => !isPush || !action.isPush)
    if (blocker) return { ok: false, error: this.waitMessage(blocker) }
    this.started.add(action)
    this.client.forget()
    try {
      return await this.answer(request)
    } finally {
      this.started.delete(action)
      this.changed()
    }
  }

  private waitMessage({ description, projectId }: StartedAction): string {
    const project = this.projectName(projectId)
    return `${description}${project ? ` in “${project}”` : ''} is running. Wait for it to finish and retry.`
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
        case 'describeProblem':
          return await this.problems.describe(request)
        case 'linkPullRequest':
          return await pullRequests.link(request)
        case 'publish':
          return await pullRequests.publish(request)
        case 'retryPush':
          return await pullRequests.retryPush(request)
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
