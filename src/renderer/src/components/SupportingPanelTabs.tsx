import { ActionIcon, Menu, Tabs, Text } from '@mantine/core'
import { PlusIcon, XIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import type { SupportingPanelContent, SupportingPanelSection } from './supportingPanelContext'

export interface OpenPanel {
  id: string
  sectionId?: string
  preview?: SupportingPanelContent
}
export interface PanelState {
  panels: OpenPanel[]
  selected: string | null
}
export interface PanelTabsProps {
  panels: (OpenPanel & SupportingPanelContent)[]
  selected: string | null
  sections: SupportingPanelSection[]
  onSelect: (id: string | null) => void
  onAdd: (section: SupportingPanelSection) => void
  onClose: (id: string, mode?: 'others' | 'right' | 'all') => void
  onMove: (id: string, targetId: string) => void
}

function ClosePanelButton({
  panel,
  onClose
}: {
  panel: PanelTabsProps['panels'][number]
  onClose: PanelTabsProps['onClose']
}): React.JSX.Element {
  return (
    <ActionIcon
      aria-label={panel.preview ? 'Close preview' : `Close ${panel.title}`}
      className="sidebar-button"
      onClick={() => onClose(panel.id)}
      size="xs"
      variant="subtle"
    >
      <XIcon aria-hidden size={12} />
    </ActionIcon>
  )
}

function usePanelTabDrag(
  id: string,
  onMove: PanelTabsProps['onMove']
): Pick<
  ReturnType<typeof useSortable>,
  | 'attributes'
  | 'listeners'
  | 'setNodeRef'
  | 'setActivatorNodeRef'
  | 'transform'
  | 'transition'
  | 'isDragging'
> & { onKeyDownCapture: (event: React.KeyboardEvent) => void } {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    items,
    index
  } = useSortable({ id })
  const onKeyDownCapture = (event: React.KeyboardEvent): void => {
    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const target = items[index + (event.key === 'ArrowLeft' ? -1 : 1)]
    if (target !== undefined) onMove(id, String(target))
  }
  return {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    onKeyDownCapture
  }
}

interface PanelTabLabelProps {
  panel: PanelTabsProps['panels'][number]
  onClose: PanelTabsProps['onClose']
  onMove: PanelTabsProps['onMove']
  onMenu: () => void
}

function PanelTabLabel({ panel, onClose, onMove, onMenu }: PanelTabLabelProps): React.JSX.Element {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    onKeyDownCapture
  } = usePanelTabDrag(panel.id, onMove)
  return (
    <div
      ref={setNodeRef}
      onKeyDownCapture={onKeyDownCapture}
      onAuxClick={(event) => {
        if (event.button !== 1) return
        event.preventDefault()
        event.stopPropagation()
        onClose(panel.id)
      }}
      className="relative flex shrink-0 items-center"
      style={{
        transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
        transition,
        zIndex: isDragging ? 1 : undefined
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        onMenu()
      }}
    >
      <Tabs.Tab
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        role="tab"
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
        value={panel.id}
        style={{ touchAction: 'none', cursor: isDragging ? 'grabbing' : 'grab' }}
      >
        <span className="block max-w-32 truncate">{panel.title}</span>
      </Tabs.Tab>
      <ClosePanelButton panel={panel} onClose={onClose} />
    </div>
  )
}

function PanelTab({
  panel,
  onClose,
  onMove
}: {
  panel: PanelTabsProps['panels'][number]
  onClose: PanelTabsProps['onClose']
  onMove: PanelTabsProps['onMove']
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <Menu
      opened={opened}
      onChange={(next) => {
        if (!next) setOpened(false)
      }}
    >
      <Menu.Target>
        <div>
          <PanelTabLabel
            panel={panel}
            onClose={onClose}
            onMove={onMove}
            onMenu={() => setOpened(true)}
          />
        </div>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <Menu.Item onClick={() => onClose(panel.id)}>Close</Menu.Item>
        <Menu.Item onClick={() => onClose(panel.id, 'others')}>Close other tabs</Menu.Item>
        <Menu.Item onClick={() => onClose(panel.id, 'right')}>Close tabs to the right</Menu.Item>
        <Menu.Item onClick={() => onClose(panel.id, 'all')}>Close all tabs</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function AddPanelMenu({
  sections,
  onAdd
}: Pick<PanelTabsProps, 'sections' | 'onAdd'>): React.JSX.Element {
  if (!sections.length) return <></>
  return (
    <Menu>
      <Menu.Target>
        <ActionIcon
          aria-label="Add supporting tab"
          className="sidebar-button shrink-0"
          variant="subtle"
        >
          <PlusIcon aria-hidden size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        {sections.map((section) => (
          <Menu.Item
            key={section.id}
            disabled={!!section.disabledReason}
            onClick={() => onAdd(section)}
            className="!text-foreground hover:!bg-background"
          >
            {section.title}
            {section.disabledReason && (
              <Text size="xs" className="!text-foreground-secondary">
                {section.disabledReason}
              </Text>
            )}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function PanelTabList({
  panels,
  sections,
  onAdd,
  onClose,
  onMove
}: Pick<
  PanelTabsProps,
  'panels' | 'sections' | 'onAdd' | 'onClose' | 'onMove'
>): React.JSX.Element {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id))
      }}
    >
      <div className="sticky top-0 z-10 flex items-center gap-1 bg-background-secondary pb-2">
        <Tabs.List aria-label="Right sidebar tabs">
          <SortableContext
            items={panels.map(({ id }) => id)}
            strategy={horizontalListSortingStrategy}
          >
            {panels.map((panel) => (
              <PanelTab key={panel.id} panel={panel} onClose={onClose} onMove={onMove} />
            ))}
          </SortableContext>
        </Tabs.List>
        <AddPanelMenu sections={sections} onAdd={onAdd} />
      </div>
    </DndContext>
  )
}

export function SupportingPanelTabs({
  panels,
  selected,
  sections,
  onSelect,
  onAdd,
  onClose,
  onMove
}: PanelTabsProps): React.JSX.Element {
  return (
    <Tabs
      keepMounted
      onChange={onSelect}
      value={selected}
      classNames={{
        list: '!flex-nowrap min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden before:!border-foreground-secondary/20',
        tab: 'sidebar-button !px-2 data-active:!border-foreground data-active:!text-foreground'
      }}
    >
      <PanelTabList
        panels={panels}
        sections={sections}
        onAdd={onAdd}
        onClose={onClose}
        onMove={onMove}
      />
      {panels.map(({ id, content }) => (
        <Tabs.Panel key={id} value={id} pt="sm">
          {content}
        </Tabs.Panel>
      ))}
      {!panels.length && (
        <Text size="sm" mt="sm">
          Open a supporting tab to inspect this workspace.
        </Text>
      )}
    </Tabs>
  )
}
