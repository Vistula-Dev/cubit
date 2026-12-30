import type { GitHubIssuesClient } from './GitHubIssuesClient.ts'
import type { TaskSourceCredentials } from '../taskSources/TaskSourceAdapter.ts'
import { TaskSourceError } from '../taskSources/TaskSourceError.ts'
import { GitHubError } from './GitHubError.ts'

export class GitHubIssuesCredentials implements TaskSourceCredentials {
  private readonly client: GitHubIssuesClient
  constructor(client: GitHubIssuesClient) {
    this.client = client
  }
  async read(): ReturnType<TaskSourceCredentials['read']> {
    try {
      return { account: await this.client.recentAccount() }
    } catch (error) {
      const cause = error instanceof TaskSourceError ? error.cause : null
      if (cause instanceof GitHubError && ['missing', 'signed-out'].includes(cause.kind))
        return { account: null }
      throw error
    }
  }
  /** GitHub CLI keeps the token, so Cubit never holds it. */
  async token(): Promise<null> {
    return null
  }
}
