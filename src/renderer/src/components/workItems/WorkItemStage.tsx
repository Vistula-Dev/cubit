import { Tooltip } from '@mantine/core'
import { getKanbanColumn } from '../../models/kanban'
import type { WorkItem } from '../../models/WorkItem'

export function WorkItemStage({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const lifecycle = workItem.lifecycleState
  const column = getKanbanColumn(lifecycle)
  return (
    <Tooltip label={lifecycle} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={`Work item stage: ${lifecycle}`}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: column.badgeColor ?? column.color }}
        />
      </span>
    </Tooltip>
  )
}
