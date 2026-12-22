import { Group, Stack, Text } from '@mantine/core'
import { useIntersection } from '@mantine/hooks'
import { GitBranchIcon } from '@phosphor-icons/react'
import { AssistantMarkdown } from '../../components/AssistantMarkdown'
import type {
  GitHubPullRequest,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'
import { useGitHubResource } from './useGitHub'
import { GitHubPullRequestStatusBadge } from './GitHubStatusBadge'
import { GitHubSetup } from './GitHubSetup'
import {
  GitHubBranchRow,
  GitHubPublicationControls,
  GitHubStatusRow
} from './GitHubWorkItemControls'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'

interface GitHubWorkItemProps {
  projectId: string
  workItemId: string
}

function PullRequestDetails({ pr }: { pr: GitHubPullRequest }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Stack gap={4} className="border-b border-foreground-secondary/30 pb-3">
        <Group gap="xs" wrap="nowrap">
          <Text component="h3" size="lg" fw={600} className="min-w-0 break-words">
            {pr.title} (#{pr.number})
          </Text>
          <GitHubPullRequestStatusBadge pr={pr} />
        </Group>
        <Group gap="xs" wrap="nowrap">
          <GitBranchIcon size={18} className="shrink-0" aria-hidden="true" />
          <Text size="xs" className="min-w-0 break-all">
            {pr.headBranch} → {pr.baseBranch}
          </Text>
        </Group>
      </Stack>
      <div className="text-sm">
        <AssistantMarkdown content={pr.body} />
      </div>
      <Text size="xs" className="!text-foreground-secondary">
        Last synced: {new Date(pr.syncedAt).toLocaleString()}
      </Text>
    </Stack>
  )
}

function WorkItemGitHubStatus({
  reply
}: {
  reply: GitHubReply<'syncWorkItem'> | null
}): React.JSX.Element {
  const pr = reply?.pullRequest
  const branch = reply?.ok ? reply.branch : pr?.headBranch
  return (
    <>
      {!reply ? (
        <Text size="sm">Loading GitHub status…</Text>
      ) : !reply.ok ? (
        <Text role="alert">
          {reply.error}
          {pr ? ' Showing the last saved status.' : ''}
        </Text>
      ) : (
        !pr && (
          <Text size="sm">
            {reply.message ??
              (branch
                ? 'No pull request linked to this branch.'
                : 'A branch is created when implementation starts.')}
          </Text>
        )
      )}
      {pr && <PullRequestDetails pr={pr} />}
    </>
  )
}

export function GitHubWorkItem(scope: GitHubWorkItemProps): React.JSX.Element {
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
      <GitHubBranchRow
        publication={branch.snapshot.publication}
        branch={reply?.ok ? reply.branch : reply?.pullRequest?.headBranch}
        refresh={branch.refresh}
      />
      <GitHubStatusRow name="Pull Request" refreshLabel="Refresh PR status" onRefresh={refresh} />
      <GitHubPublicationControls
        scope={scope}
        reply={reply}
        branch={branch}
        refresh={refresh}
        detailed
      >
        <WorkItemGitHubStatus reply={reply} />
      </GitHubPublicationControls>
      {reply?.ok && !reply.connected && (
        <GitHubSetup projectId={projectId} onClose={() => void refresh()} />
      )}
    </Stack>
  )
}

export function GitHubPullRequestPanel({
  scope
}: {
  scope: { projectId: string; workItemId: string | null }
}): React.JSX.Element {
  return scope.workItemId ? (
    <GitHubWorkItem
      key={scope.workItemId}
      projectId={scope.projectId}
      workItemId={scope.workItemId}
    />
  ) : (
    <Text size="sm">Open a Work Item to view or publish its pull request.</Text>
  )
}
