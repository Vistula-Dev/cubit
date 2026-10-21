import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import { useIntersection } from '@mantine/hooks'
import { useEffect, useState } from 'react'
import type {
  GitHubPullRequest,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'
import { githubButtonClass, githubSecondaryButtonClass, useGitHubResource } from './useGitHub'
import { GitHubPublishModal } from './GitHubPublishModal'
import { GitHubSetup } from './GitHubSetup'
import { GitHubPullRequestPicker } from './GitHubPullRequestPicker'
import { GitHubBranchPublication } from './GitHubBranchPublication'
import { refreshGitHubBranchPublication } from './useGitHubBranchPublication'

interface GitHubWorkItemProps {
  projectId: string
  workItemId: string
}

function PullRequestDetails({ pr }: { pr: GitHubPullRequest }): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Group>
        <Badge className="!bg-background-secondary !text-foreground">
          #{pr.number} · {pr.draft ? 'Draft · ' : ''}
          {pr.state}
        </Badge>
        <Text size="sm">{pr.title}</Text>
      </Group>
      <Text size="xs">
        {pr.headBranch} → {pr.baseBranch}
      </Text>
      <Text size="sm" className="whitespace-pre-wrap">
        {pr.body}
      </Text>
      <Text size="xs" className="!text-foreground-secondary">
        Last synced: {new Date(pr.syncedAt).toLocaleString()}
      </Text>
      <Button
        component="a"
        href={pr.url}
        target="_blank"
        rel="noreferrer"
        className={githubButtonClass}
      >
        Open pull request
      </Button>
    </Stack>
  )
}

function WorkItemGitHubStatus({ reply }: { reply: GitHubReply | null }): React.JSX.Element {
  const pr = reply?.pullRequest
  const branch = reply?.ok ? reply.branch : pr?.headBranch
  return (
    <>
      <Text fw={600}>GitHub</Text>
      {branch && <Text size="xs">Task branch: {branch}</Text>}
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

function publicationBlocker(reply: GitHubReply | null): string | null {
  if (!reply) return 'Checking GitHub connection…'
  if (!reply.ok) return reply.error
  if (!reply.connected)
    return 'Set up pull requests to choose this Project’s repository and target branch.'
  if (!reply.branch) return 'Start implementation to create this task’s working branch.'
  if (reply.pullRequest?.state === 'merged')
    return 'This pull request has been merged. Start a new Work Item for further changes.'
  if (reply.pullRequest?.state === 'closed')
    return 'This pull request is closed. Reopen it on GitHub, then refresh to push more changes.'
  return null
}

function usePublicationReadiness({
  projectId,
  workItemId,
  status
}: GitHubWorkItemProps & { status: GitHubReply | null }): string | null {
  const [result, setResult] = useState<{ status: GitHubReply; reply: GitHubReply } | null>(null)
  const blocker = publicationBlocker(status)
  useEffect(() => {
    if (blocker || !status) return
    let current = true
    void window.api.integrations.github
      .request({ action: 'preview', projectId, workItemId })
      .catch((): GitHubReply => ({
        ok: false,
        error: 'Could not check accepted changes. Refresh to retry.'
      }))
      .then((reply) => {
        if (current) setResult({ status, reply })
      })
    return () => {
      current = false
    }
  }, [blocker, status, projectId, workItemId])
  if (blocker) return blocker
  if (!result || result.status !== status) return 'Checking accepted changes…'
  if (!result.reply.ok) return result.reply.error
  if (!result.reply.preview) return 'Could not check accepted changes. Refresh to retry.'
  if (!result.reply.preview.commits) return 'There are no accepted changes to publish.'
  return null
}

function PublicationControl({
  projectId,
  workItemId,
  reply,
  onPublish
}: GitHubWorkItemProps & { reply: GitHubReply | null; onPublish: () => void }): React.JSX.Element {
  const blocker = usePublicationReadiness({ projectId, workItemId, status: reply })
  return (
    <Stack gap={4}>
      <Button className={githubButtonClass} disabled={Boolean(blocker)} onClick={onPublish}>
        Review and push changes
      </Button>
      {blocker && (
        <Text size="xs" className="!text-foreground-secondary">
          {blocker}
        </Text>
      )}
    </Stack>
  )
}

function WorkItemGitHubActions({
  projectId,
  workItemId,
  reply,
  refresh,
  onPublish
}: GitHubWorkItemProps & {
  reply: GitHubReply | null
  refresh: () => void
  onPublish: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Group>
        {reply?.ok && !reply.connected && <GitHubSetup projectId={projectId} onClose={refresh} />}
        <Button className={githubSecondaryButtonClass} onClick={() => void refresh()}>
          Refresh
        </Button>
      </Group>
      <PublicationControl
        projectId={projectId}
        workItemId={workItemId}
        reply={reply}
        onPublish={onPublish}
      />
    </Stack>
  )
}

export function GitHubWorkItem({ projectId, workItemId }: GitHubWorkItemProps): React.JSX.Element {
  const { ref, entry } = useIntersection<HTMLDivElement>()
  const visible = !!entry?.isIntersecting
  const { reply, refresh } = useGitHubResource(
    { action: 'workItem', projectId, workItemId },
    60000,
    visible
  )
  const refreshAll = (): void => {
    void refresh()
    void refreshGitHubBranchPublication(projectId, workItemId)
  }
  const [publishing, setPublishing] = useState(false)
  const pr = reply?.pullRequest
  return (
    <Stack ref={ref} gap="xs" component="section" aria-label="Work Item GitHub">
      <WorkItemGitHubStatus reply={reply} />
      <GitHubBranchPublication projectId={projectId} workItemId={workItemId} visible={visible} />
      <WorkItemGitHubActions
        projectId={projectId}
        workItemId={workItemId}
        reply={reply}
        refresh={refreshAll}
        onPublish={() => setPublishing(true)}
      />
      {reply?.ok && reply.connected && (
        <GitHubPullRequestPicker
          projectId={projectId}
          workItemId={workItemId}
          onLinked={refreshAll}
          onCreate={() => setPublishing(true)}
        />
      )}
      {publishing && (
        <GitHubPublishModal
          projectId={projectId}
          workItemId={workItemId}
          onClose={() => setPublishing(false)}
          onPublished={refreshAll}
          hasPullRequest={Boolean(pr)}
        />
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
