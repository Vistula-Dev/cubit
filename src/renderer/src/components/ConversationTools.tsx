import { Button, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import { ConversationActivityTimeline } from './ConversationActivityTimeline'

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
  const currentRun = conversation?.reviewRun ?? conversation?.implementationRun
  const activities = conversation?.turns.flatMap((turn) => turn.activities) ?? []
  const linked = runs.filter((run) => run.workItemId === conversation?.workItemId)
  return (
    <Stack gap="xs">
      <Text size="xs" className="!text-foreground-secondary">
        Agent activity and task workflows
      </Text>
      {currentRun && (
        <Text size="sm">
          {conversation?.purpose === 'review' ? 'Review' : 'Implementation'} Run ·{' '}
          {currentRun.status}
        </Text>
      )}
      {linked.map((run) => (
        <AgentRunDetails key={run.runId} run={run} />
      ))}
      <ConversationActivityTimeline activities={activities} />
      {!activities.length && !linked.length && !currentRun && (
        <Text size="sm">No agent activity yet.</Text>
      )}
    </Stack>
  )
}
