import type { GitHubAPI } from './github/contracts'
import type { GitHubIssuesAPI } from './github/issues'
import type { ClickUpAPI } from './clickup/contracts'

export interface IntegrationsAPI {
  github: GitHubAPI
  githubIssues: GitHubIssuesAPI
  clickup: ClickUpAPI
}
