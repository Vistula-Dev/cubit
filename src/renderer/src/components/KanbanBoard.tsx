import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  useDroppable
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Badge, Card, Stack, Text } from '@mantine/core'
import {
  kanbanColumns,
  type KanbanColumn,
  type KanbanColumnId,
  type KanbanDropTarget,
  getKanbanColumn,
  getDropTarget,
  getProjectedColumnWorkItems
} from '@renderer/models/kanban'
import { WorkItem } from '@renderer/models/WorkItem'
import { useState } from 'react'

interface KanbanBoardProps {
  onMoveWorkItem: (workItemId: string, columnId: KanbanColumnId, index: number) => void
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
  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: workItem.id
  })

  return (
    <Card
      {...attributes}
      {...listeners}
      className="cursor-grab bg-background-secondary active:cursor-grabbing"
      ref={setNodeRef}
      style={{
        opacity: isDragging ? 0 : undefined,
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition
      }}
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
      <SortableContext items={workItems.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <Stack gap="xs" p="xs" pb="xl">
          {workItems.map((workItem) => (
            <KanbanCard key={workItem.id} workItem={workItem} />
          ))}
        </Stack>
      </SortableContext>
    </section>
  )
}

function KanbanBoard({ onMoveWorkItem, workItems }: KanbanBoardProps): React.JSX.Element {
  const [activeWorkItemId, setActiveWorkItemId] = useState<string>()
  const [dropTarget, setDropTarget] = useState<KanbanDropTarget>()

  const activeWorkItem = workItems.find(({ id }) => id === activeWorkItemId)

  const handleDragStart = ({ active }: DragStartEvent): void => {
    const activeWorkItemId = String(active.id)
    setActiveWorkItemId(activeWorkItemId)
    setDropTarget(getDropTarget(workItems, activeWorkItemId, activeWorkItemId))
  }

  const handleDragOver = ({ active, over }: DragOverEvent): void => {
    if (over) setDropTarget(getDropTarget(workItems, String(active.id), String(over.id)))
  }

  const handleDragEnd = ({ active, over }: DragEndEvent): void => {
    if (over) {
      const target = getDropTarget(workItems, String(active.id), String(over.id))
      if (target) onMoveWorkItem(String(active.id), target.columnId, target.index)
    }
    setActiveWorkItemId(undefined)
    setDropTarget(undefined)
  }

  return (
    <DndContext
      onDragCancel={() => {
        setActiveWorkItemId(undefined)
        setDropTarget(undefined)
      }}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDragStart={handleDragStart}
    >
      <div className="grid gap-3 xl:grid-cols-6">
        {kanbanColumns.map((column) => (
          <KanbanColumn
            column={column}
            key={column.id}
            workItems={getProjectedColumnWorkItems(
              workItems,
              column.id,
              activeWorkItemId,
              dropTarget
            )}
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
