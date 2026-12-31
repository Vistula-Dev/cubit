import { Badge } from '@mantine/core'
import type {
  GitHubBranchPublicationStatus,
  GitHubPullRequest
} from '../../../../shared/integrations/github/contracts'
import { publicationLabel } from './branchPublicationLabels'

type StatusTone = 'grey' | 'yellow' | 'green' | 'red' | 'purple'

const toneClasses: Record<StatusTone, string> = {
  grey: '!bg-foreground-secondary/20 !text-foreground',
  yellow: '!bg-proposal-3 !text-background',
  green: '!bg-kanban-done !text-on-accent',
  red: '!bg-danger !text-on-accent',
  purple: '!bg-kanban-review !text-on-accent'
}

const branchTones: Record<GitHubBranchPublicationStatus['state'], StatusTone> = {
  unknown: 'grey',
  unpublished: 'grey',
  publishing: 'yellow',
  published: 'green',
  failed: 'grey',
  behind: 'yellow',
  diverged: 'yellow',
  unpushed: 'yellow'
}

function StatusBadge({
  tone,
  label,
  kind
}: {
  tone: StatusTone
  label: string
  kind: 'Branch' | 'PR'
}): React.JSX.Element {
  return (
    <Badge aria-label={`${kind} status`} className={`shrink-0 ${toneClasses[tone]}`}>
      {label}
    </Badge>
  )
}

export function GitHubBranchStatusBadge({
  publication
}: {
  publication: GitHubBranchPublicationStatus | null
}): React.JSX.Element {
  return (
    <StatusBadge
      kind="Branch"
      tone={publication ? branchTones[publication.state] : 'grey'}
      label={publication ? publicationLabel(publication) : 'Checking GitHub…'}
    />
  )
}

export function GitHubPullRequestStatusBadge({
  pr
}: {
  pr: GitHubPullRequest | null | undefined
}): React.JSX.Element | null {
  if (!pr) return null
  const status = pr.state === 'open' && pr.draft ? 'draft' : pr.state
  const tones: Record<typeof status, StatusTone> = {
    draft: 'grey',
    open: 'green',
    merged: 'purple',
    closed: 'red'
  }
  return <StatusBadge kind="PR" tone={tones[status]} label={status} />
}
