import { UserFacingError } from '../../UserFacingError.ts'
import type { GitHubIssuesClient } from './GitHubIssuesClient.ts'
import type { TaskSourceCredentials } from '../clickup/TaskSourceAdapter.ts'
import { GitHubError } from './GitHubError.ts'

export class GitHubIssuesCredentials implements TaskSourceCredentials {
  private cached: ReturnType<TaskSourceCredentials['read']> | null = null
  private cachedAt = 0
  constructor(private readonly client: GitHubIssuesClient) {}
  async read(): ReturnType<TaskSourceCredentials['read']> {
    if (!this.cached || Date.now() - this.cachedAt > 5000) {
      this.cachedAt = Date.now()
      // Cache display identity only; writes and execution revalidate against GitHub CLI.
      this.cached = this.client
        .account()
        .then((account) => ({ account }))
        .catch((error: unknown) => {
          this.cached = null
          if (error instanceof GitHubError && ['missing', 'signed-out'].includes(error.kind))
            return { account: null }
          throw error
        })
    }
    return this.cached
  }
  async token(): Promise<string> {
    return ''
  }
  async save(): Promise<void> {
    throw new UserFacingError(
      'Manage GitHub sign-in through the shared GitHub CLI account controls.'
    )
  }
}
