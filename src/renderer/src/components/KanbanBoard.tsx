import {
  DndContext,
  DragOverlay,
  closestCorners,
  pointerWithin,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type Active,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
  useDroppable
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { GearSixIcon, PlusIcon } from '@phosphor-icons/react'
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
  onOpenWorkItem: (workItem: WorkItem) => void
  workItems: WorkItem[]
}

interface KanbanCardProps {
  onOpenWorkItem: (workItem: WorkItem) => void
  workItem: WorkItem
}

interface WorkItemDetailsProps {
  workItem: WorkItem
}

interface KanbanColumnProps {
  column: KanbanColumn
  footer?: React.ReactNode
  onOpenWorkItem: (workItem: WorkItem) => void
  workItems: WorkItem[]
}

interface KanbanDragState {
  activeWorkItem?: WorkItem
  draggedWorkItemIdRef: React.RefObject<string | undefined>
  getColumnItems: (columnId: KanbanColumnId) => WorkItem[]
  handleDragEnd: (event: DragEndEvent) => void
  handleDragOver: (event: DragOverEvent) => void
  handleDragStart: (event: DragStartEvent) => void
  resetDrag: () => void
  sensors: ReturnType<typeof useSensors>
}

function WorkItemDetails({ workItem }: WorkItemDetailsProps): React.JSX.Element {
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

function KanbanCard({ onOpenWorkItem, workItem }: KanbanCardProps): React.JSX.Element {
  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: workItem.id
  })
  const pointerDownAt = useRef<number | undefined>(undefined)

  return (
    <Card
      {...attributes}
      {...listeners}
      className={`${isDragging ? 'cursor-grabbing' : 'cursor-pointer'} bg-background-secondary`}
      onClick={() => {
        if (!pointerDownAt.current || Date.now() - pointerDownAt.current < 300) {
          onOpenWorkItem(workItem)
        }
        pointerDownAt.current = undefined
      }}
      onPointerDown={(event) => {
        pointerDownAt.current = Date.now()
        listeners?.onPointerDown?.(event)
      }}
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

function KanbanColumn({
  column,
  footer,
  onOpenWorkItem,
  workItems
}: KanbanColumnProps): React.JSX.Element {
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
            <KanbanCard key={workItem.id} onOpenWorkItem={onOpenWorkItem} workItem={workItem} />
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

function useKanbanDrag(
  workItems: WorkItem[],
  onMoveWorkItem: KanbanBoardProps['onMoveWorkItem']
): KanbanDragState {
  const [activeWorkItemId, setActiveWorkItemId] = useState<string>()
  const [itemOrder, setItemOrder] = useState<KanbanItemOrder>()
  const itemOrderRef = useRef<KanbanItemOrder | undefined>(undefined)
  const draggedWorkItemIdRef = useRef<string | undefined>(undefined)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const getColumnItems = (columnId: KanbanColumnId): WorkItem[] => {
    const itemIds = itemOrder?.[columnId]
    if (!itemIds) return getColumnWorkItems(workItems, columnId)
    return itemIds
      .map((id) => workItems.find((workItem) => workItem.id === id))
      .filter((workItem): workItem is WorkItem => Boolean(workItem))
  }

  const handleDragOver = ({ active, over }: DragOverEvent): void => {
    const currentOrder = itemOrderRef.current
    if (!over || !currentOrder) return
    const target = getDropTarget(workItems, String(active.id), String(over.id), currentOrder)
    if (!target) return
    if (workItems.some(({ id }) => id === over.id) && isAfterOverItem(active, over)) target.index++

    const nextOrder = moveKanbanItem(currentOrder, String(active.id), target)
    if (nextOrder === currentOrder) return
    itemOrderRef.current = nextOrder
    setItemOrder(nextOrder)
  }

  const handleDragStart = ({ active }: DragStartEvent): void => {
    const activeId = String(active.id)
    const initialOrder = getKanbanItemOrder(workItems)
    setActiveWorkItemId(activeId)
    draggedWorkItemIdRef.current = activeId
    setItemOrder(initialOrder)
    itemOrderRef.current = initialOrder
  }

  const resetDrag = (): void => {
    setActiveWorkItemId(undefined)
    setItemOrder(undefined)
    itemOrderRef.current = undefined
    window.setTimeout(() => (draggedWorkItemIdRef.current = undefined), 0)
  }

  const handleDragEnd = ({ active, over }: DragEndEvent): void => {
    const currentOrder = itemOrderRef.current
    const columnId = currentOrder
      ? kanbanColumns.find(({ id }) => currentOrder[id].includes(String(active.id)))?.id
      : undefined
    if (over && currentOrder && columnId) onMoveWorkItem(String(active.id), columnId, currentOrder)
    resetDrag()
  }

  return {
    activeWorkItem: workItems.find(({ id }) => id === activeWorkItemId),
    draggedWorkItemIdRef,
    getColumnItems,
    handleDragEnd,
    handleDragOver,
    handleDragStart,
    resetDrag,
    sensors
  }
}

interface KanbanColumnsProps {
  getColumnItems: (columnId: KanbanColumnId) => WorkItem[]
  onCreateWorkItem: () => void
  onOpenWorkItem: (workItem: WorkItem) => void
}

function KanbanColumns({
  getColumnItems,
  onCreateWorkItem,
  onOpenWorkItem
}: KanbanColumnsProps): React.JSX.Element {
  return (
    <div className="grid gap-3 xl:grid-cols-6">
      {kanbanColumns.map((column) => (
        <KanbanColumn
          column={column}
          footer={
            column.id === 'backlog' ? (
              <Button
                className="hover:!bg-background-secondary"
                c="dimmed"
                fullWidth
                leftSection={<PlusIcon aria-hidden size={16} />}
                onClick={onCreateWorkItem}
                variant="transparent"
              >
                New Work Item
              </Button>
            ) : undefined
          }
          key={column.id}
          onOpenWorkItem={onOpenWorkItem}
          workItems={getColumnItems(column.id)}
        />
      ))}
    </div>
  )
}

function KanbanBoard({
  onCreateWorkItem,
  onMoveWorkItem,
  onOpenWorkItem,
  workItems
}: KanbanBoardProps): React.JSX.Element {
  const drag = useKanbanDrag(workItems, onMoveWorkItem)

  return (
    <DndContext
      collisionDetection={collisionDetection}
      onDragCancel={drag.resetDrag}
      onDragEnd={drag.handleDragEnd}
      onDragOver={drag.handleDragOver}
      onDragStart={drag.handleDragStart}
      sensors={drag.sensors}
    >
      <KanbanColumns
        getColumnItems={drag.getColumnItems}
        onCreateWorkItem={onCreateWorkItem}
        onOpenWorkItem={(workItem) => {
          if (drag.draggedWorkItemIdRef.current !== workItem.id) onOpenWorkItem(workItem)
        }}
      />
      <DragOverlay zIndex={1000}>
        {drag.activeWorkItem && (
          <Card className="cursor-grabbing bg-background-secondary" withBorder>
            <WorkItemDetails workItem={drag.activeWorkItem} />
          </Card>
        )}
      </DragOverlay>
    </DndContext>
  )
}

export default KanbanBoard
