import type { WorkItemLifecycle } from './WorkItem'
import type { WorkItem } from './WorkItem'
import type { WorkItemTimelineEntryInput } from '../../../shared/workItemTimeline.ts'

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
    lifecycleStates: [
      'planning',
      'execution_proposal',
      'preparing_implementation_plan',
      'implementation_plan_ready'
    ]
  },
  {
    id: 'running',
    name: 'In progress',
    color: 'var(--color-kanban-running)',
    lifecycleStates: [
      'implementing',
      'implementation_pending',
      'checking',
      'implementation_complete'
    ]
  },
  {
    id: 'review',
    name: 'Review',
    color: 'var(--color-kanban-review)',
    lifecycleStates: ['review']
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
    lifecycleStates: [
      'execution_proposal_failed',
      'implementation_plan_failed',
      'implementation_paused',
      'implementation_failed',
      'implementation_cancelled',
      'checks_failed'
    ]
  }
]

export function getKanbanMoveEntry(
  columnId: KanbanColumnId
): WorkItemTimelineEntryInput | undefined {
  const entries: Partial<Record<KanbanColumnId, WorkItemTimelineEntryInput>> = {
    backlog: { type: 'moved_to_draft', description: 'Moved to Draft.' },
    planning: { type: 'moved_to_planning', description: 'Moved to Planning.' },
    running: { type: 'moved_to_implementing', description: 'Moved to Implementing.' },
    review: { type: 'moved_to_review', description: 'Moved to Review.' },
    done: { type: 'moved_to_complete', description: 'Moved to Complete.' }
  }
  return entries[columnId]
}

export function canMoveWorkItemToColumn(workItem: WorkItem, columnId: KanbanColumnId): boolean {
  return workItem.assistanceMode
    ? getKanbanColumn(workItem.lifecycleState).id === columnId
    : Boolean(getKanbanMoveEntry(columnId))
}

export function recordKanbanMove(workItem: WorkItem, columnId: KanbanColumnId): boolean {
  if (!canMoveWorkItemToColumn(workItem, columnId)) return false
  if (getKanbanColumn(workItem.lifecycleState).id === columnId) return true
  const timelineEntry = getKanbanMoveEntry(columnId)
  if (!timelineEntry) return false
  workItem.recordTimelineEntry(timelineEntry)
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
