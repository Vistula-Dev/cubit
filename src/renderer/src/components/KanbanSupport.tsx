import { Group, Stack, Text } from '@mantine/core'
import type { AgentRunSnapshot } from '../../../shared/agentRuns'
import type { Conversation } from '../../../shared/conversations'
import type { Project } from '../models/Project'
import type { WorkItem } from '../models/WorkItem'
import { kanbanColumns } from '../models/kanban'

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
