import { DndContext, type DragEndEvent, useDraggable, useDroppable } from '@dnd-kit/core'
import { Card, Stack, Text } from '@mantine/core'
import {
  kanbanColumns,
  type KanbanColumn,
  type KanbanColumnId,
  getKanbanColumn
} from '@renderer/models/kanban'
import { WorkItem } from '@renderer/models/WorkItem'

interface KanbanBoardProps {
  onMoveWorkItem: (workItemId: string, columnId: KanbanColumnId) => void
  workItems: WorkItem[]
}

interface KanbanCardProps {
  workItem: WorkItem
}

interface KanbanColumnProps {
  column: KanbanColumn
  workItems: WorkItem[]
}

function KanbanCard({ workItem }: KanbanCardProps): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: workItem.id })

  return (
    <Card
      {...attributes}
      {...listeners}
      className="cursor-grab bg-background-secondary active:cursor-grabbing"
      ref={setNodeRef}
      style={{ transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined }}
      withBorder
    >
      <Text>{workItem.name}</Text>
    </Card>
  )
}

function KanbanColumn({ column, workItems }: KanbanColumnProps): React.JSX.Element {
  const { isOver, setNodeRef } = useDroppable({ id: column.id })

  return (
    <section
      className={`min-h-48 rounded-md ${isOver ? 'bg-background-secondary' : ''}`}
      ref={setNodeRef}
    >
      <Text className={`rounded-t-md font-bold ${column.headerClassName}`} p="md">
        {column.name}
      </Text>
      <Stack gap="xs" p="xs">
        {workItems.map((workItem) => (
          <KanbanCard key={workItem.id} workItem={workItem} />
        ))}
      </Stack>
    </section>
  )
}

function KanbanBoard({ onMoveWorkItem, workItems }: KanbanBoardProps): React.JSX.Element {
  const handleDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over) onMoveWorkItem(String(active.id), over.id as KanbanColumnId)
  }

  return (
    <DndContext onDragEnd={handleDragEnd}>
      <div className="grid gap-3 xl:grid-cols-6">
        {kanbanColumns.map((column) => (
          <KanbanColumn
            column={column}
            key={column.id}
            workItems={workItems
              .filter((workItem) => getKanbanColumn(workItem.lifecycleState).id === column.id)
              .sort((left, right) => left.ordering - right.ordering)}
          />
        ))}
      </div>
    </DndContext>
  )
}

export default KanbanBoard
