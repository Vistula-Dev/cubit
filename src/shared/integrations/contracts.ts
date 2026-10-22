import type { GitHubAPI } from './github/contracts'
import type { ClickUpAPI } from './clickup/contracts'

export interface IntegrationsAPI {
  github: GitHubAPI
  clickup: ClickUpAPI
}
