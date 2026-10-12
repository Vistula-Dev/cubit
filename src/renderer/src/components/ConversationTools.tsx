import { Button, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { WorkspaceToolReply } from '../../../shared/workspaceTools'
import { ConversationActivityTimeline } from './ConversationActivityTimeline'
import { WorkspaceBrowser } from './WorkspaceBrowser'
import { useSupportingPanel } from './supportingPanelContext'
import type { WorkspaceScope } from './WorkspaceFiles'
import { useWorkspaceRead } from './useWorkspaceRead'

function PullRequestDetails({ reply }: { reply: WorkspaceToolReply }): React.JSX.Element {
  const { show } = useSupportingPanel()
  if (!reply.ok)
    return (
      <Text role="alert" size="sm">
        {reply.error}
      </Text>
    )
  const pr = reply.pullRequest
  if (!pr) return <Text size="sm">No pull request found for this branch.</Text>
  return (
    <Stack gap="xs">
      <Text fw={600} size="sm">
        #{pr.number} {pr.title}
      </Text>
      <Text size="sm">
        {pr.isDraft ? 'Draft · ' : ''}
        {pr.state}
      </Text>
      <Text size="xs">
        {pr.headRefName} → {pr.baseRefName}
      </Text>
      <Button
        size="xs"
        className="!bg-background !text-foreground"
        onClick={() =>
          show({
            id: `pr:${pr.url}`,
            title: `PR #${pr.number}`,
            content: <WorkspaceBrowser initialUrl={pr.url} />
          })
        }
      >
        Open pull request
      </Button>
    </Stack>
  )
}

export function PullRequestPanel({ scope }: { scope: WorkspaceScope }): React.JSX.Element {
  const [revision, setRevision] = useState(0)
  const reply = useWorkspaceRead(scope, 'pullRequest', '', revision)
  return (
    <Stack gap="xs">
      <Text size="xs" className="!text-foreground-secondary">
        Pull request for the current workspace branch
      </Text>
      <Button
        size="xs"
        className="!bg-background !text-foreground"
        onClick={() => {
          setRevision((value) => value + 1)
        }}
      >
        Refresh pull request
      </Button>
      {reply ? <PullRequestDetails reply={reply} /> : <Text size="sm">Loading pull request…</Text>}
    </Stack>
  )
}

function AgentRunDetails({ run }: { run: AgentRunSnapshot }): React.JSX.Element {
  const [error, setError] = useState('')
  return (
    <Stack gap={4}>
      <Text size="sm">
        {run.kind.replaceAll('_', ' ')} · {run.status}
      </Text>
      {run.status === 'failed' && <Text size="sm">{run.message}</Text>}
      {run.status === 'running' && (
        <Button
          size="xs"
          className="!bg-background !text-foreground"
          onClick={() => {
            void window.api.agentRuns
              .request({ action: 'cancel', runId: run.runId })
              .then((reply) => setError(reply.error ?? ''))
              .catch(() => setError('Could not stop the workflow.'))
          }}
        >
          Stop workflow
        </Button>
      )}
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
    </Stack>
  )
}

export function AgentsPanel({
  conversation,
  runs
}: {
  conversation?: Conversation
  runs: AgentRunSnapshot[]
}): React.JSX.Element {
  const activities = conversation?.turns.flatMap((turn) => turn.activities) ?? []
  const linked = runs.filter((run) => run.workItemId === conversation?.workItemId)
  return (
    <Stack gap="xs">
      <Text size="xs" className="!text-foreground-secondary">
        Agent activity and task workflows
      </Text>
      {conversation?.implementationRun && (
        <Text size="sm">Implementation Run · {conversation.implementationRun.status}</Text>
      )}
      {linked.map((run) => (
        <AgentRunDetails key={run.runId} run={run} />
      ))}
      <ConversationActivityTimeline activities={activities} />
      {!activities.length && !linked.length && !conversation?.implementationRun && (
        <Text size="sm">No agent activity yet.</Text>
      )}
    </Stack>
  )
}
