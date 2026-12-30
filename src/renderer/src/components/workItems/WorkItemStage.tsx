import { StatusDot } from '../StatusDot'
import { getKanbanColumn } from '../../models/kanban'
import type { WorkItem } from '../../models/WorkItem'

export function WorkItemStage({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const lifecycle = workItem.lifecycleState
  const column = getKanbanColumn(lifecycle)
  return (
    <StatusDot
      label={lifecycle}
      ariaLabel={`Work item stage: ${lifecycle}`}
      color={column.badgeColor ?? column.color}
    />
  )
}
