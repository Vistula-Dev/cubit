import { Badge, Button, Group, NumberInput, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type {
  GitHubPullRequest,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'
import {
  githubButtonClass,
  githubInputClasses,
  useGitHubAction,
  useGitHubResource
} from './useGitHub'
import { GitHubPublishModal } from './GitHubPublishModal'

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
        Open on GitHub
      </Button>
    </Stack>
  )
}

function LinkPullRequest({
  projectId,
  workItemId,
  onLinked
}: GitHubWorkItemProps & { onLinked: () => void }): React.JSX.Element {
  const [number, setNumber] = useState<string | number>('')
  const action = useGitHubAction()
  return (
    <Stack gap="xs">
      <NumberInput
        label="Link existing PR number"
        classNames={githubInputClasses}
        min={1}
        max={Number.MAX_SAFE_INTEGER}
        allowDecimal={false}
        allowNegative={false}
        value={number}
        onChange={setNumber}
      />
      <Button
        className={githubButtonClass}
        disabled={action.busy || !Number.isSafeInteger(Number(number)) || Number(number) < 1}
        onClick={() =>
          void action
            .run({ action: 'linkPullRequest', projectId, workItemId, number: Number(number) })
            .then((reply) => {
              if (reply.ok) onLinked()
            })
        }
      >
        Link pull request
      </Button>
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  )
}

function WorkItemGitHubStatus({ reply }: { reply: GitHubReply | null }): React.JSX.Element {
  const pr = reply?.pullRequest
  const branch = reply?.ok ? reply.branch : pr?.headBranch
  return (
    <>
      <Text fw={600}>GitHub</Text>
      {branch && <Text size="xs">Branch: {branch}</Text>}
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

export function GitHubWorkItem({ projectId, workItemId }: GitHubWorkItemProps): React.JSX.Element {
  const { reply, refresh } = useGitHubResource({ action: 'workItem', projectId, workItemId }, 60000)
  const [publishing, setPublishing] = useState(false)
  const pr = reply?.pullRequest
  const branch = reply?.ok ? reply.branch : pr?.headBranch
  return (
    <Stack gap="xs" component="section" aria-label="Work Item GitHub">
      <WorkItemGitHubStatus reply={reply} />
      <Group>
        <Button className={githubButtonClass} onClick={() => void refresh()}>
          Refresh
        </Button>
        <Button
          className={githubButtonClass}
          disabled={
            !reply?.ok ||
            !reply.connected ||
            !branch ||
            pr?.state === 'merged' ||
            pr?.state === 'closed'
          }
          onClick={() => setPublishing(true)}
        >
          Publish / Push updates
        </Button>
      </Group>
      {branch && reply?.ok && reply.connected && (
        <LinkPullRequest projectId={projectId} workItemId={workItemId} onLinked={refresh} />
      )}
      {publishing && (
        <GitHubPublishModal
          projectId={projectId}
          workItemId={workItemId}
          onClose={() => setPublishing(false)}
          onPublished={refresh}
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
