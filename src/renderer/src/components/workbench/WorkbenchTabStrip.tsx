import type { ConversationSummary } from '../../../../shared/conversations'
import { conversationPurposeColor } from '../../models/kanban'
import { ActionIcon } from '@mantine/core'
import {
  PushPinIcon,
  XIcon,
  FoldersIcon,
  ListChecksIcon,
  ChatCircleTextIcon
} from '@phosphor-icons/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type WorkbenchGroup, type WorkbenchTab, type TabContent } from '../../models/workbenchTabs'
import {
  readWorkbenchDrag,
  startWorkbenchDrag,
  workbenchDragType
} from '../../models/workbenchDrag'
import type { WorkbenchTabs } from './useWorkbenchTabs'
import { WorkbenchTabMenu } from './WorkbenchTabMenu'
import { TabStripScrollButtons } from './TabStripOverflow'
import { useTabStripOverflow, type TabScrollEdges } from './useTabStripOverflow'
import { detachOutsideWindow } from './workbenchDragHandlers'

function TabCloseButton({
  title,
  label,
  onClose
}: {
  title: string
  label?: string
  onClose: () => void
}): React.JSX.Element {
  return (
    <ActionIcon
      aria-label={label ?? `Close ${title}`}
      className="!bg-transparent !text-foreground-secondary !opacity-0 transition-opacity group-hover/tab:!opacity-100 focus-visible:!opacity-100 hover:!bg-background-secondary"
      onClick={onClose}
      size="sm"
      variant="subtle"
    >
      <XIcon aria-hidden size={14} />
    </ActionIcon>
  )
}

export type TabStripControls = Pick<
  WorkbenchTabs,
  'session' | 'close' | 'focus' | 'promote' | 'drop' | 'pin' | 'reopen'
>

interface WorkbenchTabButtonProps {
  tab: WorkbenchTab
  conversation?: ConversationSummary
  title: string
  tabs: TabStripControls
  workspace?: WorkbenchTabs
  dragType?: string
  group: WorkbenchGroup
  onDrop: (event: React.DragEvent<HTMLDivElement>, beforeId?: string) => void
}

function usePinnedTabOffset({ tab, title, tabs }: WorkbenchTabButtonProps): {
  element: React.RefObject<HTMLDivElement | null>
  pinnedLeft: number
} {
  const element = useRef<HTMLDivElement>(null)
  const [pinnedLeft, setPinnedLeft] = useState(0)
  useLayoutEffect(() => {
    if (!tab.pinned || !element.current?.parentElement) return
    const parent = element.current.parentElement
    const update = (): void => {
      let offset = 0
      for (const sibling of parent.querySelectorAll<HTMLElement>('[data-pinned-tab]')) {
        if (sibling === element.current) break
        offset += sibling.offsetWidth
      }
      setPinnedLeft(offset)
    }
    const observer = new ResizeObserver(update)
    observer.observe(parent)
    update()
    return () => observer.disconnect()
  }, [tab.pinned, title, tabs.session.tabs])
  return { element, pinnedLeft }
}

function useWorkbenchTabDrag({
  tab,
  tabs,
  group,
  workspace,
  dragType = workbenchDragType,
  onDrop
}: WorkbenchTabButtonProps): React.HTMLAttributes<HTMLDivElement> {
  const active = group.activeId === tab.id
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const draggedIds = useRef<string[]>([])
  const clearHover = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    hoverTimer.current = null
  }
  useEffect(() => {
    window.addEventListener('dragend', clearHover)
    window.addEventListener('drop', clearHover)
    return () => {
      window.removeEventListener('dragend', clearHover)
      window.removeEventListener('drop', clearHover)
      clearHover()
    }
  }, [])
  return {
    onDragStart: (event) => {
      clearHover()
      const tabIds = tabs.session.selectedIds?.includes(tab.id)
        ? tabs.session.tabs
            .filter(
              (item) => item.groupId === group.id && tabs.session.selectedIds?.includes(item.id)
            )
            .map(({ id }) => id)
        : [tab.id]
      startWorkbenchDrag(event.dataTransfer, { tabId: tab.id, tabIds }, dragType)
      if (!workspace) event.dataTransfer.effectAllowed = 'move'
      draggedIds.current = tabIds
    },
    onDragOver: (event) => {
      if (
        !event.dataTransfer.types.includes(dragType) ||
        !workspace ||
        active ||
        hoverTimer.current
      )
        return
      hoverTimer.current = setTimeout(() => {
        tabs.focus(tab.id)
        hoverTimer.current = null
      }, 600)
    },
    onDragLeave: clearHover,
    onDragEnd: (event) => {
      clearHover()
      if (workspace) detachOutsideWindow(event, workspace, draggedIds.current)
    },
    onDrop: (event) => {
      clearHover()
      const siblings = tabs.session.tabs.filter(({ groupId }) => groupId === group.id)
      const index = siblings.findIndex(({ id }) => id === tab.id)
      const bounds = event.currentTarget.getBoundingClientRect()
      onDrop(
        event,
        event.clientX < bounds.left + bounds.width / 2 ? tab.id : siblings[index + 1]?.id
      )
    }
  }
}

function WorkbenchTabIcon({
  content,
  conversation
}: {
  content: TabContent
  conversation?: ConversationSummary
}): React.JSX.Element | null {
  if (content.kind === 'conversation') {
    const purpose = conversation?.workItemId ? conversation.purpose : undefined
    return (
      <ChatCircleTextIcon
        size={16}
        className="shrink-0 text-foreground"
        style={purpose ? { color: conversationPurposeColor(purpose) } : undefined}
        aria-label={purpose ? `Conversation purpose: ${purpose}` : undefined}
        aria-hidden={purpose ? undefined : true}
      />
    )
  }
  const Icon =
    content.kind === 'project' || content.kind === 'projectEditor'
      ? FoldersIcon
      : content.kind === 'workItem'
        ? ListChecksIcon
        : null
  return Icon ? <Icon aria-hidden size={16} className="shrink-0 text-foreground-secondary" /> : null
}

function WorkbenchTabLabel({
  tab,
  title,
  tabs,
  group,
  workspace,
  conversation
}: Omit<WorkbenchTabButtonProps, 'onDrop'>): React.JSX.Element {
  const active = group.activeId === tab.id
  return (
    <button
      aria-controls={`panel-${tab.id}`}
      aria-selected={active}
      className={`flex min-w-0 flex-1 items-center gap-2 py-1 ${workspace ? 'px-3 text-sm' : 'px-2 text-xs'} text-foreground ${tab.temporary ? '!italic' : ''}`}
      id={`tab-${tab.id}`}
      onClick={(event) =>
        tabs.focus(
          tab.id,
          event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single'
        )
      }
      onDoubleClick={() => tabs.promote(tab.id)}
      role="tab"
      tabIndex={active ? 0 : -1}
      title={title}
      type="button"
    >
      {workspace && <WorkbenchTabIcon content={tab.content} conversation={conversation} />}
      <span className="truncate">{title}</span>
    </button>
  )
}

function WorkbenchTabButton(props: WorkbenchTabButtonProps): React.JSX.Element {
  const { tab, title, tabs, group, workspace, conversation } = props
  const active = group.activeId === tab.id
  const [menuOpened, setMenuOpened] = useState(false)
  const { element, pinnedLeft } = usePinnedTabOffset(props)
  const dragHandlers = useWorkbenchTabDrag(props)
  return (
    <WorkbenchTabMenu
      tab={tab}
      tabs={tabs}
      workspace={workspace}
      opened={menuOpened}
      onChange={setMenuOpened}
    >
      <div
        className={`group/tab relative flex ${workspace ? 'max-w-56' : 'max-w-36'} shrink-0 items-center border-r border-foreground-secondary/20 transition-colors hover:bg-foreground-secondary/10 ${tab.pinned ? 'sticky z-10 left-0' : ''} ${tabs.session.selectedIds?.includes(tab.id) ? 'ring-1 ring-inset ring-foreground-secondary/60' : ''} ${active ? 'border-b-2 border-b-foreground bg-background' : 'bg-background-secondary'}`}
        draggable
        {...dragHandlers}
        ref={element}
        style={tab.pinned ? { left: pinnedLeft } : undefined}
        data-pinned-tab={tab.pinned || undefined}
        data-workbench-tab={tab.id}
        onContextMenu={(event) => {
          event.preventDefault()
          setMenuOpened(true)
        }}
        onAuxClick={(event) => {
          if (event.button === 1) {
            event.preventDefault()
            tabs.close(tab.id)
          }
        }}
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault()
        }}
      >
        <WorkbenchTabLabel
          tab={tab}
          title={title}
          tabs={tabs}
          group={group}
          workspace={workspace}
          conversation={conversation}
        />
        {tab.pinned && (
          <PushPinIcon
            aria-label="Pinned tab"
            className="shrink-0 text-foreground-secondary"
            size={14}
          />
        )}
        <TabCloseButton
          title={title}
          label={
            !workspace &&
            tab.content.kind === 'supporting' &&
            tab.content.entityId.startsWith('preview:')
              ? 'Close preview'
              : undefined
          }
          onClose={() => tabs.close(tab.id)}
        />
      </div>
    </WorkbenchTabMenu>
  )
}

interface TabDropPreviewBounds {
  left: number
  width: number
}

function TabDropPreview({ bounds }: { bounds: TabDropPreviewBounds }): React.JSX.Element {
  return (
    <div
      aria-hidden
      data-tab-drop-preview
      className="pointer-events-none absolute inset-y-0 z-30 border border-dashed border-foreground-secondary/60 bg-foreground-secondary/20"
      style={bounds}
    />
  )
}

interface WorkbenchTabStripProps {
  conversations?: ConversationSummary[]
  tabs: TabStripControls
  workspace?: WorkbenchTabs
  title: (tab: WorkbenchTab) => string
  group: WorkbenchGroup
  dragType?: string
  supporting?: boolean
}

function useWorkbenchTabStrip({
  tabs,
  group,
  dragType = workbenchDragType
}: Omit<WorkbenchTabStripProps, 'title'>): {
  strip: React.RefObject<HTMLDivElement | null>
  preview: TabDropPreviewBounds | null
  groupTabs: WorkbenchTab[]
  handlers: React.HTMLAttributes<HTMLDivElement>
  drop: (event: React.DragEvent<HTMLDivElement>, beforeId?: string) => void
} {
  const strip = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<TabDropPreviewBounds | null>(null)
  useEffect(() => {
    const clear = (): void => setPreview(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])
  const groupTabs = tabs.session.tabs.filter(({ groupId }) => groupId === group.id)
  const tabOrder = groupTabs.map(({ id }) => id).join('\0')
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [group.activeId, tabOrder])
  const drop = (event: React.DragEvent<HTMLDivElement>, beforeId?: string): void => {
    setPreview(null)
    const drag = readWorkbenchDrag(event.dataTransfer, dragType)
    if (!drag) return
    event.preventDefault()
    event.stopPropagation()
    tabs.drop(drag, { groupId: group.id, beforeId, copy: event.ctrlKey })
  }
  const handlers: React.HTMLAttributes<HTMLDivElement> = {
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(dragType)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect =
        event.dataTransfer.effectAllowed !== 'move' &&
        (event.ctrlKey || event.dataTransfer.effectAllowed === 'copy')
          ? 'copy'
          : 'move'
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left + 30) event.currentTarget.scrollLeft -= 20
      else if (event.clientX > bounds.right - 30) event.currentTarget.scrollLeft += 20
      const hovered = (event.target as Element).closest<HTMLElement>('[data-workbench-tab]')
      const target =
        hovered ??
        [...event.currentTarget.querySelectorAll<HTMLElement>('[data-workbench-tab]')].at(-1)
      if (!target) return
      const tabBounds = target.getBoundingClientRect()
      const left =
        hovered && event.clientX < tabBounds.left + tabBounds.width / 2
          ? tabBounds.left
          : tabBounds.right
      setPreview({
        left: left - bounds.left + event.currentTarget.scrollLeft,
        width: tabBounds.width
      })
    },
    onDragLeave: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPreview(null)
    },
    onDrop: drop,
    onKeyDown: (event) => {
      if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        const siblings = tabs.session.tabs.filter((tab) => tab.groupId === group.id)
        const index = siblings.findIndex((tab) => document.activeElement?.id === 'tab-' + tab.id)
        const target = index + (event.key === 'ArrowLeft' ? -1 : 1)
        if (index < 0 || target < 0 || target >= siblings.length) return
        event.preventDefault()
        event.stopPropagation()
        const before = event.key === 'ArrowLeft' ? siblings[target]?.id : siblings[target + 1]?.id
        tabs.drop({ tabId: siblings[index].id }, { groupId: group.id, beforeId: before })
        return
      }
      if (
        !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      event.preventDefault()
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const index =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
      buttons[index]?.click()
      buttons[index]?.focus()
    }
  }
  return { strip, preview, groupTabs, handlers, drop }
}

function tabOverflowStyle(edges: TabScrollEdges): React.CSSProperties {
  const opaque = 'var(--color-foreground)'
  return {
    maskImage:
      'linear-gradient(to right, ' +
      (edges.left ? 'transparent' : opaque) +
      ', ' +
      opaque +
      ' 12px, ' +
      opaque +
      ' calc(100% - 12px), ' +
      (edges.right ? 'transparent' : opaque) +
      ')'
  }
}

export function WorkbenchTabStrip(props: WorkbenchTabStripProps): React.JSX.Element {
  const { tabs, title, group, workspace, supporting, dragType, conversations } = props
  const { strip, preview, groupTabs, handlers, drop } = useWorkbenchTabStrip(props)
  const edges = useTabStripOverflow(strip, !!supporting, groupTabs.map(({ id }) => id).join('\0'))
  return (
    <>
      <div
        style={supporting ? tabOverflowStyle(edges) : undefined}
        data-supporting-tabs={supporting || undefined}
        aria-label={supporting ? 'Right sidebar tabs' : 'Workspace tabs'}
        className={`relative flex h-10 min-w-0 flex-1 shrink-0 overflow-x-auto overflow-y-hidden border-b border-foreground-secondary/20 bg-background-secondary ${supporting ? '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : '[scrollbar-width:thin]'}`}
        ref={strip}
        role="tablist"
        {...handlers}
      >
        {groupTabs.map((tab) => (
          <WorkbenchTabButton
            key={tab.id}
            tab={tab}
            conversation={
              tab.content.kind === 'conversation'
                ? conversations?.find(
                    ({ id }) => tab.content.kind === 'conversation' && id === tab.content.entityId
                  )
                : undefined
            }
            tabs={tabs}
            workspace={workspace}
            dragType={dragType}
            title={title(tab)}
            group={group}
            onDrop={drop}
          />
        ))}
        {preview && <TabDropPreview bounds={preview} />}
      </div>
      {supporting && <TabStripScrollButtons viewport={strip} edges={edges} />}
    </>
  )
}
