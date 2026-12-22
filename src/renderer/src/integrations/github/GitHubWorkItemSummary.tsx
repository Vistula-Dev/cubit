import { Button, Stack, Text } from '@mantine/core'
import { useIntersection } from '@mantine/hooks'
import { GitPullRequestIcon } from '@phosphor-icons/react'
import { useSupportingPanel } from '../../components/workspace/supportingPanelContext'
import { GitHubPullRequestStatusBadge } from './GitHubStatusBadge'
import { GitHubPullRequestPanel } from './GitHubWorkItem'
import {
  GitHubBranchRow,
  GitHubPublicationControls,
  GitHubStatusRow
} from './GitHubWorkItemControls'
import { useGitHubResource } from './useGitHub'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'
import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import { secondaryClass } from '../../components/controlClasses'

interface GitHubWorkItemSummaryProps {
  projectId: string
  workItemId: string
}

function SummaryStatus({
  reply,
  publication,
  refresh,
  refreshBranch
}: {
  reply: GitHubReply<'syncWorkItem'> | null
  publication: ReturnType<typeof useGitHubBranchPublication>['snapshot']['publication']
  refresh: () => Promise<void>
  refreshBranch: () => Promise<void>
}): React.JSX.Element {
  const pr = reply?.pullRequest
  const branch = publication?.branch ?? (reply?.ok ? reply.branch : pr?.headBranch)
  return (
    <>
      <GitHubBranchRow publication={publication} branch={branch} refresh={refreshBranch} />
      <GitHubStatusRow
        icon={<GitPullRequestIcon size={18} />}
        name={pr ? `#${pr.number} - ${pr.title}` : 'No PR found'}
        badge={<GitHubPullRequestStatusBadge pr={pr} />}
        refreshLabel="Refresh PR status"
        onRefresh={refresh}
      />
    </>
  )
}

function OpenDetailsButton({ scope }: { scope: GitHubWorkItemSummaryProps }): React.JSX.Element {
  const { show } = useSupportingPanel()
  return (
    <Button
      className={secondaryClass}
      onClick={() =>
        show({
          id: 'pull-request',
          title: 'GitHub Pull Request',
          content: <GitHubPullRequestPanel scope={scope} />
        })
      }
    >
      Open details
    </Button>
  )
}

export function GitHubWorkItemSummary(scope: GitHubWorkItemSummaryProps): React.JSX.Element {
  const { projectId, workItemId } = scope
  const { ref, entry } = useIntersection<HTMLDivElement>()
  const visible = !!entry?.isIntersecting
  const { reply, refresh } = useGitHubResource(
    { action: 'syncWorkItem', projectId, workItemId },
    60000,
    visible
  )
  const branch = useGitHubBranchPublication(projectId, workItemId, visible)
  return (
    <Stack ref={ref} gap="xs" component="section" aria-label="Work Item GitHub">
      <Text fw={600}>GitHub</Text>
      <SummaryStatus
        reply={reply}
        publication={branch.snapshot.publication}
        refresh={refresh}
        refreshBranch={branch.refresh}
      />
      <GitHubPublicationControls
        scope={scope}
        reply={reply}
        branch={branch}
        refresh={refresh}
        details={<OpenDetailsButton scope={scope} />}
      />
    </Stack>
  )
}
