import { ArchiveControl } from './ArchivedWorkItems'
import { kanbanColumnIds } from '../../models/kanban'
import { z } from 'zod'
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
import { GearSixIcon, CaretLeftIcon } from '@phosphor-icons/react'
import { ActionIcon, Badge, Card, Group, Stack, Text, UnstyledButton } from '@mantine/core'
import {
  kanbanColumns,
  type KanbanColumn,
  type KanbanColumnId,
  type KanbanItemOrder,
  canMoveWorkItemToColumn,
  getColumnWorkItems,
  getKanbanColumn,
  getDropTarget,
  getKanbanItemOrder,
  moveKanbanItem,
  moveKanbanItemOver
} from '../../models/kanban'
import type { WorkItem } from '../../models/WorkItem'
import { useRef, useState, type ReactNode } from 'react'
import { useTabValue } from '../workbench/tabContext'

const savedColumnsSchema = z.array(z.enum(kanbanColumnIds))
const noColumns: KanbanColumnId[] = []

interface KanbanBoardProps {
  onMoveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  workItems: WorkItem[]
}

interface KanbanCardProps {
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  workItem: WorkItem
}

interface WorkItemDetailsProps {
  actions?: ReactNode
  workItem: WorkItem
}

interface KanbanColumnProps {
  column: KanbanColumn
  collapsed: boolean
  onToggle: () => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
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

function WorkItemDetails({ actions, workItem }: WorkItemDetailsProps): React.JSX.Element {
  const column = getKanbanColumn(workItem.lifecycleState)
  const badgeColor = column.badgeColor ?? column.color

  return (
    <Stack gap="xs">
      <Group wrap="nowrap" justify="space-between">
        <Text fw={700}>{workItem.name}</Text>
        {actions}
      </Group>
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
  const [menuOpened, setMenuOpened] = useState(false)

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
      onDoubleClick={() => onOpenWorkItem(workItem, true)}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpened(true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (!event.repeat) onOpenWorkItem(workItem, event.key === 'Enter')
        } else listeners?.onKeyDown?.(event)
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
      <WorkItemDetails
        workItem={workItem}
        actions={
          <ArchiveControl item={workItem} menu={{ opened: menuOpened, onChange: setMenuOpened }} />
        }
      />
    </Card>
  )
}

function ColumnLabel({
  column,
  count
}: {
  column: KanbanColumn
  count: number
}): React.JSX.Element {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap font-bold">
      {column.name}
      <span
        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-xs"
        style={{ color: column.color }}
      >
        {count}
      </span>
    </span>
  )
}

function ColumnHeader({
  column,
  count,
  onToggle
}: {
  column: KanbanColumn
  count: number
  onToggle: () => void
}): React.JSX.Element {
  return (
    <Group
      className="group rounded-t-md !text-foreground"
      gap={4}
      justify="space-between"
      px="xs"
      py={6}
      wrap="nowrap"
      style={{ backgroundColor: column.color }}
    >
      <ColumnLabel column={column} count={count} />
      <ActionIcon
        aria-label={`Collapse ${column.name} column`}
        aria-expanded={true}
        className="shrink-0 !bg-transparent !text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onToggle}
        size="xs"
        variant="transparent"
      >
        <CaretLeftIcon aria-hidden />
      </ActionIcon>
    </Group>
  )
}

function KanbanColumn({
  column,
  collapsed,
  onToggle,
  onOpenWorkItem,
  workItems
}: KanbanColumnProps): React.JSX.Element {
  const { isOver, setNodeRef } = useDroppable({ id: column.id })
  return (
    <section
      aria-label={`${column.name} column`}
      className={`kanban-column min-w-0 rounded-md ${collapsed ? 'kanban-column-collapsed' : 'min-h-48'} ${isOver ? 'bg-background-secondary' : ''}`}
      ref={setNodeRef}
    >
      {collapsed ? (
        <UnstyledButton
          aria-label={`Expand ${column.name} column`}
          aria-expanded={false}
          className="kanban-expand w-full rounded-md !text-foreground"
          style={{ backgroundColor: column.color }}
          onClick={onToggle}
        >
          <span className="kanban-collapsed-label">
            <ColumnLabel column={column} count={workItems.length} />
          </span>
        </UnstyledButton>
      ) : (
        <>
          <ColumnHeader column={column} count={workItems.length} onToggle={onToggle} />
          <SortableContext
            id={column.id}
            items={workItems.map(({ id }) => id)}
            strategy={verticalListSortingStrategy}
          >
            <Stack gap="xs" p="xs" pb="xl">
              {workItems.map((workItem) => (
                <KanbanCard key={workItem.id} onOpenWorkItem={onOpenWorkItem} workItem={workItem} />
              ))}
            </Stack>
          </SortableContext>
        </>
      )}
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

  const workItemsById = new Map(workItems.map((item) => [item.id, item]))
  const getColumnItems = (columnId: KanbanColumnId): WorkItem[] => {
    const itemIds = itemOrder?.[columnId]
    if (!itemIds) return getColumnWorkItems(workItems, columnId)
    return itemIds
      .map((id) => workItemsById.get(id))
      .filter((workItem): workItem is WorkItem => Boolean(workItem))
  }

  const updateItemOrder = (
    active: Active,
    over: Over,
    currentOrder: KanbanItemOrder
  ): KanbanItemOrder => {
    const target = getDropTarget(workItems, String(active.id), String(over.id), currentOrder)
    if (!target) return currentOrder
    const activeWorkItem = workItemsById.get(String(active.id))
    if (!activeWorkItem || !canMoveWorkItemToColumn(activeWorkItem, target.columnId))
      return currentOrder
    const sourceColumnId = kanbanColumns.find(({ id }) =>
      currentOrder[id].includes(String(active.id))
    )?.id
    const overWorkItem = workItems.some(({ id }) => id === over.id)
    if (sourceColumnId === target.columnId && overWorkItem) return currentOrder
    if (overWorkItem && isAfterOverItem(active, over)) target.index++
    return moveKanbanItem(currentOrder, String(active.id), target)
  }

  const handleDragOver = ({ active, over }: DragOverEvent): void => {
    const currentOrder = itemOrderRef.current
    if (!over || !currentOrder) return
    const nextOrder = updateItemOrder(active, over, currentOrder)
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
    const finalOrder =
      over && currentOrder && workItems.some(({ id }) => id === over.id)
        ? moveKanbanItemOver(currentOrder, String(active.id), String(over.id))
        : currentOrder
    const columnId = finalOrder
      ? kanbanColumns.find(({ id }) => finalOrder[id].includes(String(active.id)))?.id
      : undefined
    if (over && finalOrder && columnId) onMoveWorkItem(String(active.id), columnId, finalOrder)
    resetDrag()
  }

  return {
    activeWorkItem: workItemsById.get(activeWorkItemId ?? ''),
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
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
}

function KanbanColumns({ getColumnItems, onOpenWorkItem }: KanbanColumnsProps): React.JSX.Element {
  const [collapsed, setCollapsed] = useTabValue('collapsed-columns', savedColumnsSchema, noColumns)
  return (
    <div className="kanban-layout">
      <div className="kanban-columns">
        {kanbanColumns.map((column) => (
          <KanbanColumn
            column={column}
            collapsed={collapsed.includes(column.id)}
            onToggle={() =>
              setCollapsed((current) =>
                current.includes(column.id)
                  ? current.filter((id) => id !== column.id)
                  : [...current, column.id]
              )
            }
            key={column.id}
            onOpenWorkItem={onOpenWorkItem}
            workItems={getColumnItems(column.id)}
          />
        ))}
      </div>
    </div>
  )
}

export function KanbanBoard({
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
        onOpenWorkItem={(workItem, permanent) => {
          if (drag.draggedWorkItemIdRef.current !== workItem.id) onOpenWorkItem(workItem, permanent)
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
