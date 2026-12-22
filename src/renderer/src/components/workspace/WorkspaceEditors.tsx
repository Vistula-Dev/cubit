import { useEffect, useRef, useState } from 'react'
import { ActionIcon } from '@mantine/core'
import { DotsSixIcon, LockIcon } from '@phosphor-icons/react'
import {
  readWorkspaceDrag,
  startWorkspaceDrag,
  workspaceDragType
} from '../../models/workspaceDrag'
import {
  splitSide,
  workspaceRegions,
  type WorkspaceBounds,
  type WorkspaceRegion
} from './workspaceLayout'
import {
  updateLayout,
  type SplitSide,
  type WorkspaceGroup,
  type WorkspaceSplit,
  type WorkspaceTab
} from '../../models/workspaceTabs'
import { WorkspaceTabPane } from './WorkspaceTabPane'
import { WorkspaceTabStrip } from './WorkspaceTabStrip'
import type { WorkspaceTabs } from './useWorkspaceTabs'
import { WorkspaceGroupControls } from './WorkspaceGroupControls'
import { detachOutsideWindow } from './workspaceDragHandlers'

const tabStripHeight = 40
const regionInset = 2

function regionStyle(bounds: WorkspaceBounds, body = false): React.CSSProperties {
  return {
    left: `calc(${bounds.left}% + ${regionInset}px)`,
    top: `calc(${bounds.top}% + ${regionInset + (body ? tabStripHeight : 0)}px)`,
    width: `calc(${bounds.width}% - ${regionInset * 2}px)`,
    height: `calc(${bounds.height}% - ${regionInset * 2 + (body ? tabStripHeight : 0)}px)`
  }
}

interface SplitHandleProps {
  split: WorkspaceSplit
  bounds: WorkspaceBounds
  tabs: WorkspaceTabs
  container: React.RefObject<HTMLDivElement | null>
}

function splitHandlers({
  split,
  bounds,
  tabs,
  container
}: SplitHandleProps): React.HTMLAttributes<HTMLDivElement> {
  const horizontal = split.direction === 'horizontal'
  const resize = (ratio: number): void =>
    tabs.setSession((current) => ({
      ...current,
      layout: updateLayout(current.layout, split.id, (node) =>
        node.kind === 'split' ? { ...node, ratio: Math.max(0.1, Math.min(0.9, ratio)) } : node
      )
    }))
  return {
    style: horizontal
      ? {
          left: `calc(${bounds.left + bounds.width * split.ratio}% - 2px)`,
          top: `${bounds.top}%`,
          height: `${bounds.height}%`
        }
      : {
          top: `calc(${bounds.top + bounds.height * split.ratio}% - 2px)`,
          left: `${bounds.left}%`,
          width: `${bounds.width}%`
        },
    onDoubleClick: () => resize(0.5),
    onKeyDown: (event) => {
      const keys = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
      if (!keys.includes(event.key)) return
      event.preventDefault()
      resize(split.ratio + (event.key === keys[0] ? -0.05 : 0.05))
    },
    onPointerDown: (event) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
    },
    onPointerMove: (event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      const box = container.current?.getBoundingClientRect()
      if (!box) return
      const position = horizontal
        ? ((event.clientX - box.left) / box.width) * 100
        : ((event.clientY - box.top) / box.height) * 100
      resize(
        (position - (horizontal ? bounds.left : bounds.top)) /
          (horizontal ? bounds.width : bounds.height)
      )
    }
  }
}

function SplitHandle(props: SplitHandleProps): React.JSX.Element {
  const horizontal = props.split.direction === 'horizontal'
  return (
    <div
      aria-label="Resize editor groups"
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-valuemin={10}
      aria-valuemax={90}
      aria-valuenow={Math.round(props.split.ratio * 100)}
      className={`absolute z-20 touch-none hover:bg-foreground-secondary/40 focus-visible:bg-foreground-secondary/40 ${horizontal ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'}`}
      role="separator"
      tabIndex={0}
      {...splitHandlers(props)}
    />
  )
}

interface DropPlacement {
  groupId: string
  side?: SplitSide
}

function DropHighlight({
  placement,
  bounds
}: {
  placement: DropPlacement
  bounds: WorkspaceBounds
}): React.JSX.Element {
  const side = placement.side
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-30 border-2 border-foreground-secondary bg-foreground-secondary/20"
      style={{
        ...regionStyle(bounds, true),
        ...(side === 'left' || side === 'right'
          ? { width: `calc(${bounds.width / 2}% - 4px)` }
          : {}),
        ...(side === 'right' ? { left: `calc(${bounds.left + bounds.width / 2}% + 2px)` } : {}),
        ...(side === 'top' || side === 'bottom'
          ? { height: `calc(${bounds.height / 2}% - ${tabStripHeight / 2 + regionInset}px)` }
          : {}),
        ...(side === 'bottom'
          ? { top: `calc(${bounds.top + bounds.height / 2}% + ${tabStripHeight / 2}px)` }
          : {})
      }}
    />
  )
}

function useWorkspaceDrop(
  tabs: WorkspaceTabs,
  container: React.RefObject<HTMLDivElement | null>,
  groups: WorkspaceRegion[]
): { placement: DropPlacement | null; handlers: React.HTMLAttributes<HTMLDivElement> } {
  const [placement, setPlacement] = useState<DropPlacement | null>(null)
  useEffect(() => {
    const clear = (): void => setPlacement(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])
  const target = (event: React.DragEvent<HTMLDivElement>): DropPlacement | null => {
    const element = (event.target as Element).closest<HTMLElement>('[data-workspace-group]')
    const groupId = element?.dataset.workspaceGroup
    const frame = groups.find(({ node }) => node.id === groupId)
    const box = container.current?.getBoundingClientRect()
    if (!frame || !groupId || !box) return null
    const bounds = frame.bounds
    const x =
      (event.clientX - box.left - (box.width * bounds.left) / 100) /
      ((box.width * bounds.width) / 100)
    const y =
      (event.clientY - box.top - (box.height * bounds.top) / 100 - tabStripHeight - regionInset) /
      ((box.height * bounds.height) / 100 - tabStripHeight - regionInset * 2)
    return { groupId, side: splitSide(x, y) }
  }
  const isTabStrip = (event: React.DragEvent<HTMLDivElement>): boolean =>
    !!(event.target as Element).closest('[role="tablist"]')
  return {
    placement,
    handlers: {
      onDragOverCapture: (event) => {
        if (!event.dataTransfer.types.includes(workspaceDragType)) return
        if (isTabStrip(event)) {
          setPlacement(null)
          return
        }
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect =
          event.ctrlKey || event.dataTransfer.effectAllowed === 'copy' ? 'copy' : 'move'
        setPlacement(target(event))
      },
      onDragLeave: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPlacement(null)
      },
      onDropCapture: (event) => {
        if (isTabStrip(event)) return
        const drag = readWorkspaceDrag(event.dataTransfer)
        const destination = target(event)
        setPlacement(null)
        if (!drag || !destination) return
        event.preventDefault()
        event.stopPropagation()
        tabs.drop(drag, {
          groupId: destination.groupId,
          side: destination.side,
          copy: event.ctrlKey
        })
      }
    }
  }
}

interface WorkspaceEditorsProps {
  tabs: WorkspaceTabs
  title: (tab: WorkspaceTab) => string
  children: (tab: WorkspaceTab, inner: boolean) => React.ReactNode
}

interface EditorGroupFrameProps {
  group: WorkspaceGroup
  bounds: WorkspaceBounds
  tabs: WorkspaceTabs
  title: WorkspaceEditorsProps['title']
}

function EditorGroupToolbar({
  group,
  tabs,
  title
}: Omit<EditorGroupFrameProps, 'bounds'>): React.JSX.Element {
  return (
    <div className="flex h-10 shrink-0 items-center bg-background-secondary">
      <ActionIcon
        aria-label="Drag editor group"
        title="Drag this editor group"
        variant="subtle"
        className="!bg-background-secondary !text-foreground-secondary"
        draggable
        onDragStart={(event) => startWorkspaceDrag(event.dataTransfer, { groupId: group.id })}
        onDragEnd={(event) =>
          detachOutsideWindow(
            event,
            tabs,
            tabs.session.tabs.filter((tab) => tab.groupId === group.id).map(({ id }) => id)
          )
        }
        size="xs"
      >
        <DotsSixIcon aria-hidden size={14} />
      </ActionIcon>
      {group.locked && (
        <LockIcon aria-label="Locked group" className="text-foreground-secondary" size={14} />
      )}
      <div className="min-w-0 flex-1">
        <WorkspaceTabStrip workspace={tabs} tabs={tabs} title={title} group={group} />
      </div>
      <WorkspaceGroupControls tabs={tabs} group={group} />
    </div>
  )
}

function EditorGroupFrame({
  group,
  bounds,
  tabs,
  title
}: EditorGroupFrameProps): React.JSX.Element {
  return (
    <section
      aria-label="Editor group"
      aria-owns={
        tabs.session.tabs
          .filter(({ groupId }) => groupId === group.id)
          .map(({ id }) => `panel-${id}`)
          .join(' ') || undefined
      }
      data-workspace-group={group.id}
      hidden={!!tabs.session.maximizedGroupId && tabs.session.maximizedGroupId !== group.id}
      onPointerDown={() => tabs.setSession((current) => ({ ...current, activeGroupId: group.id }))}
      className={`absolute flex min-h-0 min-w-0 flex-col border border-foreground-secondary/20 ${!tabs.session.tabs.length && !group.keepEmpty ? 'invisible' : ''} ${tabs.session.activeGroupId === group.id ? 'ring-1 ring-inset ring-foreground-secondary/40' : ''}`}
      style={regionStyle(bounds)}
    >
      <EditorGroupToolbar group={group} tabs={tabs} title={title} />
    </section>
  )
}

function TabViews({
  tab,
  tabs,
  bounds,
  children
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  bounds: WorkspaceBounds
  children: WorkspaceEditorsProps['children']
}): React.JSX.Element {
  const primary = regionStyle(bounds, true)
  const secondary = { ...primary }
  if (tab.innerView?.direction === 'horizontal') {
    primary.width = secondary.width = `calc(${bounds.width / 2}% - ${regionInset * 2}px)`
    secondary.left = `calc(${bounds.left + bounds.width / 2}% + ${regionInset}px)`
  } else if (tab.innerView) {
    primary.height =
      secondary.height = `calc(${bounds.height / 2}% - ${tabStripHeight / 2 + regionInset * 2}px)`
    secondary.top = `calc(${bounds.top + bounds.height / 2}% + ${tabStripHeight / 2 + regionInset}px)`
  }
  return (
    <>
      <WorkspaceTabPane key={tab.id} tab={tab} tabs={tabs} style={primary}>
        {children(tab, false)}
      </WorkspaceTabPane>
      {tab.innerView && (
        <WorkspaceTabPane key={`${tab.id}-inner`} tab={tab} tabs={tabs} style={secondary} inner>
          {children(tab, true)}
        </WorkspaceTabPane>
      )}
    </>
  )
}

function EditorContents({
  tabs,
  title,
  children,
  groups
}: WorkspaceEditorsProps & { groups: WorkspaceRegion[] }): React.JSX.Element {
  // Stable sibling panes keep editors mounted when tabs move between groups.
  return (
    <>
      {groups.map(
        ({ node, bounds }) =>
          node.kind === 'group' && (
            <EditorGroupFrame
              key={node.id}
              group={node}
              bounds={bounds}
              tabs={tabs}
              title={title}
            />
          )
      )}
      {tabs.session.tabs.map((tab) => {
        const region = groups.find(({ node }) => node.id === tab.groupId)
        return (
          region && (
            <TabViews key={tab.id} tab={tab} tabs={tabs} bounds={region.bounds}>
              {children}
            </TabViews>
          )
        )
      })}
    </>
  )
}

export function WorkspaceEditors(props: WorkspaceEditorsProps): React.JSX.Element {
  const { tabs } = props
  const container = useRef<HTMLDivElement>(null)
  const regions = workspaceRegions(tabs.session.layout)
  const groups = regions
    .filter((region) => region.node.kind === 'group')
    .map((region) =>
      region.node.id === tabs.session.maximizedGroupId
        ? { ...region, bounds: { left: 0, top: 0, width: 100, height: 100 } }
        : region
    )
  const { placement, handlers } = useWorkspaceDrop(tabs, container, groups)
  return (
    <div
      aria-label="Workspace editors"
      data-workspace-group={tabs.session.activeGroupId}
      className="relative min-h-0 flex-1 overflow-hidden"
      ref={container}
      {...handlers}
    >
      <EditorContents {...props} groups={groups} />
      {regions.map(
        ({ node, bounds }) =>
          node.kind === 'split' &&
          !tabs.session.maximizedGroupId && (
            <SplitHandle
              key={node.id}
              split={node}
              bounds={bounds}
              tabs={tabs}
              container={container}
            />
          )
      )}
      {placement &&
        groups
          .filter(({ node }) => node.id === placement.groupId)
          .map(({ node, bounds }) => (
            <DropHighlight key={node.id} placement={placement} bounds={bounds} />
          ))}
    </div>
  )
}
