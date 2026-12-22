import type { GitHubIssuesClient } from './GitHubIssuesClient.ts'
import type { TaskSourceCredentials } from '../taskSources/TaskSourceAdapter.ts'
import { TaskSourceError } from '../taskSources/TaskSourceError.ts'
import { GitHubError } from './GitHubError.ts'

export class GitHubIssuesCredentials implements TaskSourceCredentials {
  private readonly client: GitHubIssuesClient
  private cached: ReturnType<TaskSourceCredentials['read']> | null = null
  private cachedAt = 0
  constructor(client: GitHubIssuesClient) {
    this.client = client
  }
  async read(): ReturnType<TaskSourceCredentials['read']> {
    if (!this.cached || Date.now() - this.cachedAt > 5000) {
      this.cachedAt = Date.now()
      // Cache display identity only; writes and execution revalidate against GitHub CLI.
      this.cached = this.client
        .account()
        .then((account) => ({ account }))
        .catch((error: unknown) => {
          this.cached = null
          const cause = error instanceof TaskSourceError ? error.cause : null
          if (cause instanceof GitHubError && ['missing', 'signed-out'].includes(cause.kind))
            return { account: null }
          throw error
        })
    }
    return this.cached
  }
  /** GitHub CLI keeps the token, so Cubit never holds it. */
  async token(): Promise<null> {
    return null
  }
}
