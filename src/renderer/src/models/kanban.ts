import type { WorkItemLifecycle } from './WorkItem'
import type { WorkItem } from './WorkItem'

export type KanbanColumnId = 'backlog' | 'planning' | 'running' | 'review' | 'done' | 'attention'

export interface KanbanColumn {
  id: KanbanColumnId
  lifecycleStates: WorkItemLifecycle[]
  name: string
  color: string
}

export interface KanbanDropTarget {
  columnId: KanbanColumnId
  index: number
}

export const kanbanColumns: KanbanColumn[] = [
  {
    id: 'backlog',
    name: 'Backlog',
    color: 'var(--color-background-secondary)',
    lifecycleStates: ['draft']
  },
  {
    id: 'planning',
    name: 'Planning',
    color: 'var(--color-kanban-planning)',
    lifecycleStates: ['planning']
  },
  {
    id: 'running',
    name: 'Running',
    color: 'var(--color-kanban-running)',
    lifecycleStates: ['implementing']
  },
  {
    id: 'review',
    name: 'Review',
    color: 'var(--color-kanban-review)',
    lifecycleStates: ['awaiting_publication_approval']
  },
  {
    id: 'done',
    name: 'Done',
    color: 'var(--color-kanban-done)',
    lifecycleStates: ['completed']
  },
  {
    id: 'attention',
    name: 'Attention',
    color: 'var(--color-kanban-attention)',
    lifecycleStates: ['failed']
  }
]

export function canTransitionWorkItem(
  _current: WorkItemLifecycle,
  _next: WorkItemLifecycle
): boolean {
  void _current
  void _next
  return true
}

export function getKanbanColumn(lifecycleState: WorkItemLifecycle): KanbanColumn {
  return (
    kanbanColumns.find((column) => column.lifecycleStates.includes(lifecycleState)) ??
    kanbanColumns[0]
  )
}

export function getColumnWorkItems(workItems: WorkItem[], columnId: KanbanColumnId): WorkItem[] {
  return workItems
    .filter((workItem) => getKanbanColumn(workItem.lifecycleState).id === columnId)
    .sort((left, right) => left.ordering - right.ordering)
}

export function getDropTarget(
  workItems: WorkItem[],
  activeWorkItemId: string,
  overId: string
): KanbanDropTarget | undefined {
  const overWorkItem = workItems.find(({ id }) => id === overId)
  const columnId =
    kanbanColumns.find(({ id }) => id === overId)?.id ??
    (overWorkItem ? getKanbanColumn(overWorkItem.lifecycleState).id : undefined)
  if (!columnId) return undefined

  if (overId === activeWorkItemId) {
    return {
      columnId,
      index: getColumnWorkItems(workItems, columnId).findIndex(({ id }) => id === activeWorkItemId)
    }
  }

  const items = getColumnWorkItems(workItems, columnId).filter(({ id }) => id !== activeWorkItemId)
  const index = overWorkItem ? items.findIndex(({ id }) => id === overId) : -1
  return { columnId, index: index < 0 ? items.length : index }
}

export function getProjectedColumnWorkItems(
  workItems: WorkItem[],
  columnId: KanbanColumnId,
  activeWorkItemId?: string,
  dropTarget?: KanbanDropTarget
): WorkItem[] {
  const items = getColumnWorkItems(workItems, columnId).filter(({ id }) => id !== activeWorkItemId)
  const activeWorkItem = workItems.find(({ id }) => id === activeWorkItemId)
  if (activeWorkItem && dropTarget?.columnId === columnId) {
    items.splice(dropTarget.index, 0, activeWorkItem)
  }
  return items
}
