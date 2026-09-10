import type { WorkItemLifecycle } from './WorkItem'

export type KanbanColumnId = 'backlog' | 'planning' | 'running' | 'review' | 'done' | 'attention'

export interface KanbanColumn {
  id: KanbanColumnId
  lifecycleStates: WorkItemLifecycle[]
  name: string
  headerClassName: string
}

export const kanbanColumns: KanbanColumn[] = [
  {
    id: 'backlog',
    name: 'Backlog',
    headerClassName: 'bg-background-secondary',
    lifecycleStates: ['draft']
  },
  {
    id: 'planning',
    name: 'Planning',
    headerClassName: 'bg-kanban-planning',
    lifecycleStates: ['planning']
  },
  {
    id: 'running',
    name: 'Running',
    headerClassName: 'bg-kanban-running',
    lifecycleStates: ['implementing']
  },
  {
    id: 'review',
    name: 'Review',
    headerClassName: 'bg-kanban-review',
    lifecycleStates: ['awaiting_publication_approval']
  },
  {
    id: 'done',
    name: 'Done',
    headerClassName: 'bg-kanban-done',
    lifecycleStates: ['completed']
  },
  {
    id: 'attention',
    name: 'Attention',
    headerClassName: 'bg-kanban-attention',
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
