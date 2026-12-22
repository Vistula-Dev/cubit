import type { GitHubAPI } from './github/contracts.ts'
import type { GitHubIssuesAPI } from './github/issues.ts'
import type { ClickUpAPI } from './clickup/contracts.ts'

export interface IntegrationsAPI {
  github: GitHubAPI
  githubIssues: GitHubIssuesAPI
  clickup: ClickUpAPI
}
