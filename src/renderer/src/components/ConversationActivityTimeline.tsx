import { Badge, Button, Code, Group, Stack, Text } from '@mantine/core'
import type { ConversationActivity, PermissionDecision } from '../../../shared/conversations'

type PermissionHandler = (id: string, decision: PermissionDecision) => Promise<void>

function PermissionControls({
  activityId,
  onPermission,
  allowForRun
}: {
  activityId: string
  onPermission: PermissionHandler
  allowForRun: boolean
}): React.JSX.Element {
  return (
    <Group mt="xs">
      <Button
        className="!bg-foreground !text-background"
        onClick={() => void onPermission(activityId, 'allowOnce')}
      >
        Allow once
      </Button>
      <Button
        className="!bg-foreground !text-background"
        disabled={!allowForRun}
        onClick={() => void onPermission(activityId, 'allowForRun')}
      >
        Allow for Run
      </Button>
      <Button
        className="!bg-background !text-foreground"
        onClick={() => void onPermission(activityId, 'deny')}
        variant="default"
      >
        Deny
      </Button>
    </Group>
  )
}

function Activity({
  activity,
  onPermission,
  allowForRun
}: {
  activity: ConversationActivity
  onPermission?: PermissionHandler
  allowForRun: boolean
}): React.JSX.Element {
  return (
    <details
      className="rounded-sm bg-background-secondary px-3 py-2"
      open={activity.type === 'permission' && activity.status === 'pending' ? true : undefined}
    >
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
        <PermissionControls
          activityId={activity.id}
          onPermission={onPermission}
          allowForRun={allowForRun}
        />
      )}
    </details>
  )
}

export function ConversationActivityTimeline({
  activities,
  onPermission,
  allowForRun = false
}: {
  activities: ConversationActivity[]
  onPermission?: PermissionHandler
  allowForRun?: boolean
}): React.JSX.Element | null {
  if (!activities.length) return null
  return (
    <Stack gap="xs">
      <Text c="dimmed" size="sm">
        Activity
      </Text>
      {activities.map((activity) => (
        <Activity
          activity={activity}
          key={activity.id}
          onPermission={onPermission}
          allowForRun={allowForRun}
        />
      ))}
    </Stack>
  )
}
