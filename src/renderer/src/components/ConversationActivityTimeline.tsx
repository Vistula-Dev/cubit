import { Badge, Button, Code, Group, Stack, Text } from '@mantine/core'
import type { ConversationActivity } from '../../../shared/conversations'

function Activity({
  activity,
  onPermission
}: {
  activity: ConversationActivity
  onPermission?: (id: string, decision: 'accept' | 'decline') => Promise<void>
}): React.JSX.Element {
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
      {activity.type === 'permission' && activity.status === 'pending' && onPermission && (
        <Group mt="xs">
          <Button
            className="!bg-background-secondary !text-foreground"
            onClick={() => void onPermission(activity.id, 'accept')}
          >
            Allow once
          </Button>
          <Button
            className="!bg-background-secondary !text-foreground"
            onClick={() => void onPermission(activity.id, 'decline')}
            variant="default"
          >
            Decline
          </Button>
        </Group>
      )}
    </details>
  )
}

export function ConversationActivityTimeline({
  activities,
  onPermission
}: {
  activities: ConversationActivity[]
  onPermission?: (id: string, decision: 'accept' | 'decline') => Promise<void>
}): React.JSX.Element | null {
  if (!activities.length) return null
  return (
    <Stack gap="xs">
      <Text c="dimmed" size="sm">
        Activity
      </Text>
      {activities.map((activity) => (
        <Activity activity={activity} key={activity.id} onPermission={onPermission} />
      ))}
    </Stack>
  )
}
