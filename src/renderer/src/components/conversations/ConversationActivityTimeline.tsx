import { Badge, Button, Code, Group, Stack, Text } from '@mantine/core'
import type { ConversationActivity, PermissionDecision } from '../../../../shared/conversations'
import { buttonClass } from '../controlClasses'
import { usePlaceTarget } from '../navigation/usePlaceTarget'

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
      <Button className={buttonClass} onClick={() => void onPermission(activityId, 'allowOnce')}>
        Allow once
      </Button>
      <Button
        className={buttonClass}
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

/** The Turn that the activities belong to. */
export interface ActivityOwner {
  conversationId: string
  turnId: string
}

interface ActivityProps {
  activity: ConversationActivity
  onPermission?: PermissionHandler
  allowForRun: boolean
}

function Activity({
  ref,
  activity,
  onPermission,
  allowForRun
}: ActivityProps & { ref?: React.Ref<HTMLDetailsElement> }): React.JSX.Element {
  return (
    <details
      ref={ref}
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

/** An activity that a place can open. */
function ActivityTarget({
  owner,
  ...props
}: ActivityProps & { owner: ActivityOwner }): React.JSX.Element {
  const target = usePlaceTarget<HTMLDetailsElement>({
    kind: 'activity',
    ...owner,
    activityId: props.activity.id
  })
  return <Activity {...props} ref={target} />
}

export function ConversationActivityTimeline({
  activities,
  owner,
  onPermission,
  allowForRun = false
}: {
  activities: ConversationActivity[]
  /** Missing where the activities are only repeated, so that places do not open there. */
  owner?: ActivityOwner
  onPermission?: PermissionHandler
  allowForRun?: boolean
}): React.JSX.Element | null {
  if (!activities.length) return null
  return (
    <Stack gap="xs">
      <Text c="dimmed" size="sm">
        Activity
      </Text>
      {activities.map((activity) => {
        const props = { activity, onPermission, allowForRun }
        return owner ? (
          <ActivityTarget key={activity.id} {...props} owner={owner} />
        ) : (
          <Activity key={activity.id} {...props} />
        )
      })}
    </Stack>
  )
}
