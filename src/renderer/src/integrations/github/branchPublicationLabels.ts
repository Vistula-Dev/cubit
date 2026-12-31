import type { GitHubBranchPublicationStatus } from '../../../../shared/integrations/github/contracts'

export function publicationLabel({ state, ahead, error }: GitHubBranchPublicationStatus): string {
  switch (state) {
    case 'publishing':
      return 'Pushing…'
    case 'published':
      return 'Up to date on GitHub'
    case 'unpushed':
      return ahead === 1 ? '1 commit not pushed' : ahead + ' commits not pushed'
    case 'behind':
      return 'GitHub has newer commits'
    case 'diverged':
      return 'Branches have diverged'
    case 'unknown':
      return 'Could not check GitHub'
    case 'failed':
      if (error) return 'Could not check GitHub'
  }
  return 'Branch not published'
}
