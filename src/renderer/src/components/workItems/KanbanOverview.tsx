import { Group, Stack, Text } from '@mantine/core'
import type { Project } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'
import { kanbanColumns } from '../../models/kanban'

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
            {workItems.filter((item) => item.lifecycleState === column.lifecycleState).length}
          </Text>
        </Group>
      ))}
    </>
  )
}

export function KanbanOverview({
  project,
  workItems
}: {
  project: Project
  workItems: WorkItem[]
}): React.JSX.Element {
  const activeWorkItems = workItems.filter((item) => {
    const status = item.implementationRuns.at(-1)?.status
    return status === 'active' || status === 'starting'
  })
  return (
    <Stack gap="sm">
      <Text fw={600}>{project.name}</Text>
      <Text size="sm">
        {workItems.length} Work Items · {activeWorkItems.length} active
      </Text>
      <KanbanStageCounts workItems={workItems} />
    </Stack>
  )
}
