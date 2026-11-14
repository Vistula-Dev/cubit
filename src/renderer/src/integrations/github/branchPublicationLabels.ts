import type { GitHubBranchPublicationStatus } from '../../../../shared/integrations/github/contracts'

export const publicationLabels: Record<GitHubBranchPublicationStatus['state'], string> = {
  unpublished: 'Unpublished',
  publishing: 'Publishing',
  published: 'Published',
  unpushed: 'Published (changes not pushed)',
  failed: 'Publish failed',
  unknown: 'Status unavailable'
}
