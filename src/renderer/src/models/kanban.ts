import type { WorkItemLifecycle } from './WorkItem'
import type { WorkItem } from './WorkItem'

export type KanbanColumnId = 'backlog' | 'planning' | 'running' | 'review' | 'done' | 'attention'

export interface KanbanColumn {
  id: KanbanColumnId
  lifecycleStates: WorkItemLifecycle[]
  name: string
  color: string
  badgeColor?: string
}

export interface KanbanDropTarget {
  columnId: KanbanColumnId
  index: number
}

export type KanbanItemOrder = Record<KanbanColumnId, string[]>

export const kanbanColumns: KanbanColumn[] = [
  {
    id: 'backlog',
    name: 'Backlog',
    color: 'var(--color-background-secondary)',
    badgeColor: 'var(--color-foreground-secondary)',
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
    name: 'In progress',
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

const nextLifecycleState: Record<WorkItemLifecycle, WorkItemLifecycle | null> = {
  draft: 'planning',
  planning: 'implementing',
  implementing: 'awaiting_publication_approval',
  awaiting_publication_approval: 'completed',
  completed: null,
  failed: 'planning'
}

export function canTransitionWorkItem(
  current: WorkItemLifecycle,
  next: WorkItemLifecycle
): boolean {
  return current === next || nextLifecycleState[current] === next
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

export function getKanbanItemOrder(workItems: WorkItem[]): KanbanItemOrder {
  return kanbanColumns.reduce(
    (order, { id }) => ({ ...order, [id]: getColumnWorkItems(workItems, id).map(({ id }) => id) }),
    {} as KanbanItemOrder
  )
}

export function getDropTarget(
  workItems: WorkItem[],
  activeWorkItemId: string,
  overId: string,
  itemOrder?: KanbanItemOrder
): KanbanDropTarget | undefined {
  const overWorkItem = workItems.find(({ id }) => id === overId)
  const columnId =
    kanbanColumns.find(({ id }) => id === overId)?.id ??
    kanbanColumns.find(({ id }) => itemOrder?.[id].includes(overId))?.id ??
    (overWorkItem ? getKanbanColumn(overWorkItem.lifecycleState).id : undefined)
  if (!columnId) return undefined

  const items = itemOrder?.[columnId] ?? getColumnWorkItems(workItems, columnId).map(({ id }) => id)

  if (overId === activeWorkItemId) {
    return {
      columnId,
      index: items.indexOf(activeWorkItemId)
    }
  }

  const index = overWorkItem ? items.indexOf(overId) : -1
  return { columnId, index: index < 0 ? items.length : index }
}

export function moveKanbanItem(
  itemOrder: KanbanItemOrder,
  workItemId: string,
  dropTarget: KanbanDropTarget
): KanbanItemOrder {
  const sourceColumnId = kanbanColumns.find(({ id }) => itemOrder[id].includes(workItemId))?.id
  if (!sourceColumnId) return itemOrder

  const nextOrder = Object.fromEntries(
    Object.entries(itemOrder).map(([id, itemIds]) => [id, [...itemIds]])
  ) as KanbanItemOrder
  const sourceItems = nextOrder[sourceColumnId]
  const sourceIndex = sourceItems.indexOf(workItemId)
  if (sourceIndex < 0) return itemOrder
  sourceItems.splice(sourceIndex, 1)

  const targetItems = nextOrder[dropTarget.columnId]
  const targetIndex = Math.min(
    targetItems.length,
    sourceColumnId === dropTarget.columnId && sourceIndex < dropTarget.index
      ? dropTarget.index - 1
      : dropTarget.index
  )
  if (sourceColumnId === dropTarget.columnId && sourceIndex === targetIndex) return itemOrder
  targetItems.splice(targetIndex, 0, workItemId)
  return nextOrder
}
