import { UnacceptedWorkLine } from './UnacceptedWorkLine'
import { pullRequestStatus } from './pullRequestStatus'
import { Button, Stack, Text } from '@mantine/core'
import { GitPullRequestIcon } from '@phosphor-icons/react'
import { useSupportingPanel } from '../../components/workbench/supportingPanelContext'
import { GitHubPullRequestStatusBadge } from './GitHubStatusBadge'
import { GitHubPullRequestPanel } from './GitHubWorkItem'
import {
  GitHubBranchRow,
  GitHubPublicationControls,
  GitHubStatusRow
} from './GitHubWorkItemControls'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'
import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import { secondaryClass } from '../../components/controlClasses'
import { useGitHubWorkItem, type GitHubWorkItemScope } from './useGitHubWorkItem'

function SummaryStatus({
  scope,
  reply,
  publication,
  refresh,
  refreshBranch
}: {
  scope: GitHubWorkItemScope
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
      <UnacceptedWorkLine scope={scope} publication={publication} />
      <GitHubStatusRow
        icon={<GitPullRequestIcon size={18} />}
        name={pr ? `#${pr.number} - ${pr.title}` : pullRequestStatus(reply)}
        badge={<GitHubPullRequestStatusBadge pr={pr} />}
        refreshLabel="Refresh PR status"
        onRefresh={refresh}
      />
      {pr && reply && !reply.ok && (
        <Text role="alert" size="sm">
          {pullRequestStatus(reply)}
        </Text>
      )}
    </>
  )
}

function OpenDetailsButton({ scope }: { scope: GitHubWorkItemScope }): React.JSX.Element {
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

export function GitHubWorkItemSummary(scope: GitHubWorkItemScope): React.JSX.Element {
  const { ref, reply, refresh, branch } = useGitHubWorkItem(scope)
  return (
    <Stack ref={ref} gap="xs" component="section" aria-label="Work Item GitHub">
      <Text fw={600}>GitHub</Text>
      <SummaryStatus
        scope={scope}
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
