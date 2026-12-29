import { Badge, Code, Stack, Text } from '@mantine/core'
import type { ConversationActivity } from '../../../../shared/conversations'
import { usePlaceTarget } from '../navigation/usePlaceTarget'
import { PermissionRequest, type PermissionHandler } from './PermissionRequest'

/** The Turn that the activities belong to. */
export interface ActivityOwner {
  conversationId: string
  turnId: string
}

interface ActivityProps {
  activity: ConversationActivity
  onPermission?: PermissionHandler
  allowForRun: boolean
  onOpenDiff?: (diff: string, file?: string) => void
}

function Activity({
  ref,
  activity,
  onPermission,
  allowForRun,
  onOpenDiff
}: ActivityProps & { ref?: React.Ref<HTMLDetailsElement> }): React.JSX.Element {
  if (activity.type === 'permission') {
    return (
      <PermissionRequest
        ref={ref}
        activity={activity}
        allowForRun={allowForRun}
        onOpenDiff={onOpenDiff}
        onPermission={onPermission}
      />
    )
  }
  return (
    <details ref={ref} className="rounded-sm bg-background-secondary px-3 py-2">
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
  allowForRun = false,
  onOpenDiff
}: {
  activities: ConversationActivity[]
  /** Missing where the activities are only repeated, so that places do not open there. */
  owner?: ActivityOwner
  onPermission?: PermissionHandler
  allowForRun?: boolean
  onOpenDiff?: (diff: string, file?: string) => void
}): React.JSX.Element | null {
  if (!activities.length) return null
  return (
    <Stack gap="xs">
      <Text c="dimmed" size="sm">
        Activity
      </Text>
      {activities.map((activity) => {
        const props = { activity, onPermission, allowForRun, onOpenDiff }
        return owner ? (
          <ActivityTarget key={activity.id} {...props} owner={owner} />
        ) : (
          <Activity key={activity.id} {...props} />
        )
      })}
    </Stack>
  )
}
