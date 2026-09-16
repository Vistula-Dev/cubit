import { Badge, Code, Stack, Text } from '@mantine/core'
import type { ConversationActivity } from '../../../shared/conversations'

function Activity({ activity }: { activity: ConversationActivity }): React.JSX.Element {
  return (
    <details className="rounded-sm bg-background-secondary px-3 py-2">
      <summary className="cursor-pointer">
        <Badge
          mr="xs"
          style={{ backgroundColor: 'var(--color-background)', color: 'var(--color-foreground)' }}
        >
          {activity.status}
        </Badge>
        {activity.title}
      </summary>
      {activity.detail && (
        <Code block className="mt-2 whitespace-pre-wrap">
          {activity.detail}
        </Code>
      )}
    </details>
  )
}

export function ConversationActivityTimeline({
  activities
}: {
  activities: ConversationActivity[]
}): React.JSX.Element | null {
  if (!activities.length) return null
  return (
    <Stack gap="xs">
      <Text c="dimmed" size="sm">
        Activity
      </Text>
      {activities.map((activity) => (
        <Activity activity={activity} key={activity.id} />
      ))}
    </Stack>
  )
}
