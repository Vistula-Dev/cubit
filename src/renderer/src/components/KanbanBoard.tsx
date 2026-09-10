import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
  useDraggable,
  useDroppable
} from '@dnd-kit/core'
import { Badge, Card, Stack, Text } from '@mantine/core'
import {
  kanbanColumns,
  type KanbanColumn,
  type KanbanColumnId,
  getKanbanColumn
} from '@renderer/models/kanban'
import { WorkItem } from '@renderer/models/WorkItem'
import { useState } from 'react'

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

function WorkItemDetails({ workItem }: KanbanCardProps): React.JSX.Element {
  const column = getKanbanColumn(workItem.lifecycleState)

  return (
    <Stack gap="xs">
      <Text fw={700}>{workItem.name}</Text>
      <Badge style={{ backgroundColor: column.color, color: 'var(--color-foreground)' }}>
        {workItem.lifecycleState}
      </Badge>
    </Stack>
  )
}

function KanbanCard({ workItem }: KanbanCardProps): React.JSX.Element {
  const { attributes, isDragging, listeners, setNodeRef } = useDraggable({ id: workItem.id })

  return (
    <Card
      {...attributes}
      {...listeners}
      className="cursor-grab bg-background-secondary active:cursor-grabbing"
      ref={setNodeRef}
      style={{ opacity: isDragging ? 0 : undefined }}
      withBorder
    >
      <WorkItemDetails workItem={workItem} />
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
      <Text className="rounded-t-md font-bold" p="md" style={{ backgroundColor: column.color }}>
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
  const [activeWorkItemId, setActiveWorkItemId] = useState<string>()

  const activeWorkItem = workItems.find(({ id }) => id === activeWorkItemId)

  const handleDragStart = ({ active }: DragStartEvent): void =>
    setActiveWorkItemId(String(active.id))

  const handleDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over) onMoveWorkItem(String(active.id), over.id as KanbanColumnId)
    setActiveWorkItemId(undefined)
  }

  return (
    <DndContext
      onDragCancel={() => setActiveWorkItemId(undefined)}
      onDragEnd={handleDragEnd}
      onDragStart={handleDragStart}
    >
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
      <DragOverlay zIndex={1000}>
        {activeWorkItem && (
          <Card className="bg-background-secondary" withBorder>
            <WorkItemDetails workItem={activeWorkItem} />
          </Card>
        )}
      </DragOverlay>
    </DndContext>
  )
}

export default KanbanBoard
