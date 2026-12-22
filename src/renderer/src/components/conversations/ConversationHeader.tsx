import { Anchor, Badge, Group, Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'

export type ConversationStage = 'planning' | 'implementing' | 'review'

const stageBadges: Record<ConversationStage, { label: string; color: string }> = {
  planning: { label: 'planning', color: '!bg-kanban-planning' },
  implementing: { label: 'implementation', color: '!bg-kanban-running' },
  review: { label: 'review', color: '!bg-kanban-review' }
}

export function ConversationHeader({
  conversation,
  workItem,
  stage,
  onOpenWorkItem
}: {
  conversation: Conversation | null
  workItem: WorkItem | null
  stage: ConversationStage
  onOpenWorkItem: (workItemId: string) => void
}): React.JSX.Element {
  const { label, color } = stageBadges[stage]
  return (
    <Stack gap={4}>
      <Text component="h1" fw={600} size="lg">
        {conversation?.title ?? 'New Conversation'}
      </Text>
      <Group gap="xs">
        {workItem && (
          <>
            <Anchor
              className="!text-foreground-secondary hover:!text-foreground"
              href={`#work-item-${workItem.id}`}
              onClick={(event) => {
                event.preventDefault()
                onOpenWorkItem(workItem.id)
              }}
              size="sm"
            >
              {workItem.name}
            </Anchor>
            <Text aria-hidden c="dimmed" size="sm">
              ·
            </Text>
          </>
        )}
        <Badge
          className={`${color} !text-foreground !normal-case [font-variant:small-caps]`}
          size="lg"
        >
          {label}
        </Badge>
      </Group>
    </Stack>
  )
}
