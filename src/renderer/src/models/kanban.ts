import type { WorkItemLifecycle } from './WorkItem'

export type KanbanColumnId = 'backlog' | 'planning' | 'running' | 'review' | 'done' | 'attention'

export interface KanbanColumn {
  id: KanbanColumnId
  lifecycleStates: WorkItemLifecycle[]
  name: string
  color: string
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
