import type { ConversationSummary } from '../../../shared/conversations'
import type { WorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'
import type { WorkItem } from './WorkItem'

export const kanbanColumnIds = ['backlog', 'planning', 'running', 'review', 'done'] as const
export type KanbanColumnId = (typeof kanbanColumnIds)[number]

export interface KanbanColumn {
  id: KanbanColumnId
  lifecycleState: WorkItemLifecycle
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
    lifecycleState: 'draft'
  },
  {
    id: 'planning',
    name: 'Planning',
    color: 'var(--color-kanban-planning)',
    lifecycleState: 'planning'
  },
  {
    id: 'running',
    name: 'In progress',
    color: 'var(--color-kanban-running)',
    lifecycleState: 'implementing'
  },
  {
    id: 'review',
    name: 'Review',
    color: 'var(--color-kanban-review)',
    lifecycleState: 'review'
  },
  {
    id: 'done',
    name: 'Done',
    color: 'var(--color-kanban-done)',
    lifecycleState: 'completed'
  }
]

export function conversationPurposeColor(purpose: ConversationSummary['purpose']): string {
  switch (purpose) {
    case 'general':
      return 'var(--color-foreground)'
    case 'planning':
      return getKanbanColumn('planning').color
    case 'implementation':
      return getKanbanColumn('implementing').color
    case 'review':
      return getKanbanColumn('review').color
  }
}

/** Automated Work Items change columns only through their workflow. */
export function canMoveWorkItemToColumn(workItem: WorkItem, columnId: KanbanColumnId): boolean {
  return !workItem.assistanceMode || getKanbanColumn(workItem.lifecycleState).id === columnId
}

export function getKanbanColumn(lifecycleState: WorkItemLifecycle): KanbanColumn {
  return kanbanColumns.find((column) => column.lifecycleState === lifecycleState)!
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

export function moveKanbanItemOver(
  itemOrder: KanbanItemOrder,
  workItemId: string,
  overWorkItemId: string
): KanbanItemOrder {
  const columnId = kanbanColumns.find(
    ({ id }) => itemOrder[id].includes(workItemId) && itemOrder[id].includes(overWorkItemId)
  )?.id
  if (!columnId) return itemOrder
  const sourceIndex = itemOrder[columnId].indexOf(workItemId)
  const overIndex = itemOrder[columnId].indexOf(overWorkItemId)
  return moveKanbanItem(itemOrder, workItemId, {
    columnId,
    index: overIndex + (sourceIndex < overIndex ? 1 : 0)
  })
}
