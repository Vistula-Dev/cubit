import { ConversationTime } from './TurnTime'
import { Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../../shared/conversations'
import { ConversationActivityTimeline } from './ConversationActivityTimeline'

export function AgentsPanel({ conversation }: { conversation?: Conversation }): React.JSX.Element {
  const currentRun = conversation?.reviewRun ?? conversation?.implementationRun
  const activities = conversation?.turns.flatMap((turn) => turn.activities) ?? []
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
      {conversation && <ConversationTime conversation={conversation} />}
      <ConversationActivityTimeline activities={activities} />
      {!activities.length && !currentRun && <Text size="sm">No agent activity yet.</Text>}
    </Stack>
  )
}
