import {
  DndContext,
  DragOverlay,
  closestCorners,
  pointerWithin,
  type CollisionDetection,
  type Active,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
  useDroppable
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { GearSixIcon } from '@phosphor-icons/react'
import { Badge, Button, Card, Group, Stack, Text } from '@mantine/core'
import {
  kanbanColumns,
  type KanbanColumn,
  type KanbanColumnId,
  type KanbanItemOrder,
  getColumnWorkItems,
  getKanbanColumn,
  getDropTarget,
  getKanbanItemOrder,
  moveKanbanItem
} from '@renderer/models/kanban'
import { WorkItem } from '@renderer/models/WorkItem'
import { useRef, useState } from 'react'

interface KanbanBoardProps {
  onCreateWorkItem: () => void
  onMoveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
  workItems: WorkItem[]
}

interface KanbanCardProps {
  workItem: WorkItem
}

interface KanbanColumnProps {
  column: KanbanColumn
  footer?: React.ReactNode
  workItems: WorkItem[]
}

function WorkItemDetails({ workItem }: KanbanCardProps): React.JSX.Element {
  const column = getKanbanColumn(workItem.lifecycleState)
  const badgeColor = column.badgeColor ?? column.color

  return (
    <Stack gap="xs">
      <Text fw={700}>{workItem.name}</Text>
      <Group gap="xs">
        <Badge style={{ backgroundColor: badgeColor, color: 'var(--color-foreground)' }}>
          {workItem.lifecycleState}
        </Badge>
        {workItem.assistanceMode && (
          <GearSixIcon aria-hidden size={16} style={{ color: badgeColor }} weight="bold" />
        )}
      </Group>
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

function KanbanColumn({ column, footer, workItems }: KanbanColumnProps): React.JSX.Element {
  const { isOver, setNodeRef } = useDroppable({ id: column.id })

  return (
    <section
      className={`min-h-48 rounded-md ${isOver ? 'bg-background-secondary' : ''}`}
      ref={setNodeRef}
    >
      <Text className="rounded-t-md font-bold" p="md" style={{ backgroundColor: column.color }}>
        {column.name}
      </Text>
      <SortableContext
        id={column.id}
        items={workItems.map(({ id }) => id)}
        strategy={verticalListSortingStrategy}
      >
        <Stack gap="xs" p="xs" pb={footer ? 'xs' : 'xl'}>
          {workItems.map((workItem) => (
            <KanbanCard key={workItem.id} workItem={workItem} />
          ))}
        </Stack>
      </SortableContext>
      {footer}
    </section>
  )
}

function isAfterOverItem(active: Active, over: Over): boolean {
  const translated = active.rect.current.translated
  return Boolean(
    translated && translated.top + translated.height / 2 > over.rect.top + over.rect.height / 2
  )
}

const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args)
  const pointerColumn = pointerCollisions.find(({ id }) =>
    kanbanColumns.some((column) => column.id === id)
  )
  const cardCollision = pointerCollisions.find(
    ({ id }) => !kanbanColumns.some((column) => column.id === id)
  )
  if (cardCollision) return [cardCollision]

  const closestCard = closestCorners(args).find(({ id }) => {
    if (kanbanColumns.some((column) => column.id === id)) return false
    return (
      !pointerColumn ||
      args.droppableContainers.find((container) => container.id === id)?.data.current?.sortable
        ?.containerId === pointerColumn.id
    )
  })
  return closestCard
    ? [closestCard]
    : pointerCollisions.length
      ? pointerCollisions
      : closestCorners(args)
}

function KanbanBoard({
  onCreateWorkItem,
  onMoveWorkItem,
  workItems
}: KanbanBoardProps): React.JSX.Element {
  const [activeWorkItemId, setActiveWorkItemId] = useState<string>()
  const [itemOrder, setItemOrder] = useState<KanbanItemOrder | undefined>(undefined)
  const itemOrderRef = useRef<KanbanItemOrder | undefined>(undefined)

  const activeWorkItem = workItems.find(({ id }) => id === activeWorkItemId)

  const getColumnItems = (columnId: KanbanColumnId): WorkItem[] => {
    const itemIds = itemOrder?.[columnId]
    if (!itemIds) return getColumnWorkItems(workItems, columnId)
    return itemIds
      .map((id) => workItems.find((workItem) => workItem.id === id))
      .filter((workItem): workItem is WorkItem => Boolean(workItem))
  }

  const updateItemOrder = ({ active, over }: DragOverEvent): void => {
    const currentOrder = itemOrderRef.current
    if (!over || !currentOrder) return

    const target = getDropTarget(workItems, String(active.id), String(over.id), currentOrder)
    if (!target) return

    if (workItems.some(({ id }) => id === over.id) && isAfterOverItem(active, over)) {
      target.index += 1
    }
    const nextOrder = moveKanbanItem(currentOrder, String(active.id), target)
    if (nextOrder === currentOrder) return
    itemOrderRef.current = nextOrder
    setItemOrder(nextOrder)
  }

  const handleDragStart = ({ active }: DragStartEvent): void => {
    const activeWorkItemId = String(active.id)
    const initialOrder = getKanbanItemOrder(workItems)
    setActiveWorkItemId(activeWorkItemId)
    setItemOrder(initialOrder)
    itemOrderRef.current = initialOrder
  }

  const handleDragOver = (event: DragOverEvent): void => updateItemOrder(event)

  const handleDragEnd = ({ active, over }: DragEndEvent): void => {
    const currentOrder = itemOrderRef.current
    if (over && currentOrder) {
      const columnId = kanbanColumns.find(({ id }) =>
        currentOrder[id].includes(String(active.id))
      )?.id
      if (columnId) onMoveWorkItem(String(active.id), columnId, currentOrder)
    }
    setActiveWorkItemId(undefined)
    setItemOrder(undefined)
    itemOrderRef.current = undefined
  }

  return (
    <DndContext
      collisionDetection={collisionDetection}
      onDragCancel={() => {
        setActiveWorkItemId(undefined)
        setItemOrder(undefined)
        itemOrderRef.current = undefined
      }}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDragStart={handleDragStart}
    >
      <div className="grid gap-3 xl:grid-cols-6">
        {kanbanColumns.map((column) => (
          <KanbanColumn
            column={column}
            footer={
              column.id === 'backlog' ? (
                <Button
                  className="hover:!bg-background-secondary"
                  fullWidth
                  onClick={onCreateWorkItem}
                  style={{ color: 'var(--color-foreground-secondary)' }}
                  variant="transparent"
                >
                  + New Work Item
                </Button>
              ) : undefined
            }
            key={column.id}
            workItems={getColumnItems(column.id)}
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
