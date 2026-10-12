import { Card, Group, Stack, Text } from '@mantine/core'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { Conversation } from '../../../shared/conversations'
import type { Project } from '../models/Project'
import type { WorkItem } from '../models/WorkItem'
import { kanbanColumns } from '../models/kanban'
import { getBoardAttentionItems, type BoardAttentionItem } from './boardAttention'

function AttentionCard({
  workItem,
  reason,
  onOpenWorkItem
}: BoardAttentionItem & {
  onOpenWorkItem: (workItem: WorkItem) => void
}): React.JSX.Element {
  return (
    <Card
      component="button"
      type="button"
      aria-label={workItem.name}
      className="!border-foreground-secondary/20 !bg-background !text-foreground cursor-pointer text-left hover:!bg-foreground-secondary/20 focus-visible:outline-2 focus-visible:outline-foreground"
      padding="sm"
      withBorder
      onClick={() => onOpenWorkItem(workItem)}
    >
      <Text component="span" size="xs" fw={600}>
        {workItem.name}
      </Text>
      <Text component="span" className="!text-foreground-secondary" size="xs" mt={2}>
        {reason}
      </Text>
    </Card>
  )
}

function KanbanStageCounts({ workItems }: { workItems: WorkItem[] }): React.JSX.Element {
  return (
    <>
      {kanbanColumns.map((column) => (
        <Group justify="space-between" key={column.id} wrap="nowrap">
          <Group gap="xs" wrap="nowrap">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: column.badgeColor ?? column.color }}
            />
            <Text size="sm">{column.name}</Text>
          </Group>
          <Text aria-label={`${column.name} Work Items`} size="sm">
            {
              workItems.filter((item) => column.lifecycleStates.includes(item.lifecycleState))
                .length
            }
          </Text>
        </Group>
      ))}
    </>
  )
}

export function KanbanOverview({
  project,
  workItems,
  conversations,
  agentRuns
}: {
  project: Project
  workItems: WorkItem[]
  conversations: Conversation[]
  agentRuns: AgentRunSnapshot[]
}): React.JSX.Element {
  const activeWorkItems = new Set([
    ...agentRuns
      .filter(
        (run) => run.status === 'running' && workItems.some(({ id }) => id === run.workItemId)
      )
      .map(({ workItemId }) => workItemId),
    ...conversations
      .filter(
        ({ implementationRun }) =>
          implementationRun?.status === 'active' || implementationRun?.status === 'starting'
      )
      .flatMap(({ workItemId }) => (workItemId ? [workItemId] : []))
  ])
  return (
    <Stack gap="sm">
      <Text fw={600}>{project.name}</Text>
      <Text size="sm">
        {workItems.length} Work Items · {activeWorkItems.size} active
      </Text>
      <KanbanStageCounts workItems={workItems} />
    </Stack>
  )
}

export function KanbanAttention({
  workItems,
  conversations,
  onOpenWorkItem
}: {
  workItems: WorkItem[]
  conversations: Conversation[]
  onOpenWorkItem: (workItem: WorkItem) => void
}): React.JSX.Element {
  const items = getBoardAttentionItems(workItems, conversations)
  return (
    <Stack gap="xs">
      <Text className="!text-foreground-secondary" size="xs">
        Work Items needing a decision or help
      </Text>
      {!items.length && <Text size="sm">No Work Items need attention.</Text>}
      {items.map(({ workItem, reason }) => (
        <AttentionCard
          key={workItem.id}
          workItem={workItem}
          reason={reason}
          onOpenWorkItem={onOpenWorkItem}
        />
      ))}
    </Stack>
  )
}
