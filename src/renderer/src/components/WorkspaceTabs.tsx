import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core'
import { PushPinIcon, XIcon } from '@phosphor-icons/react'
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import {
  activeTabId,
  workspaceGroups,
  type WorkspaceGroup,
  type WorkspaceTab
} from '../models/workspaceTabs'
import { readWorkspaceDrag, startWorkspaceDrag, workspaceDragType } from '../models/workspaceDrag'
import { TabContext, type TabControls } from './tabContext'
import {
  SupportingPanelContext,
  type SupportingPanelContent,
  type SupportingPanelControls
} from './supportingPanelContext'
import type { WorkspaceTabs } from './useWorkspaceTabs'
import WorkspaceTabMenu from './WorkspaceTabMenu'
import { detachOutsideWindow } from './workspaceDragHandlers'

function TabCloseButton({
  title,
  onClose
}: {
  title: string
  onClose: () => void
}): React.JSX.Element {
  return (
    <ActionIcon
      aria-label={`Close ${title}`}
      className="!bg-transparent !text-foreground-secondary !opacity-0 transition-opacity group-hover/tab:!opacity-100 focus-visible:!opacity-100 hover:!bg-background-secondary"
      onClick={onClose}
      size="sm"
      variant="subtle"
    >
      <XIcon aria-hidden size={14} />
    </ActionIcon>
  )
}

interface WorkspaceTabButtonProps {
  tab: WorkspaceTab
  title: string
  tabs: WorkspaceTabs
  group: WorkspaceGroup
  onDrop: (event: React.DragEvent<HTMLDivElement>, beforeId?: string) => void
}

function usePinnedTabOffset({ tab, title, tabs }: WorkspaceTabButtonProps): {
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

function useWorkspaceTabDrag({
  tab,
  tabs,
  group,
  onDrop
}: WorkspaceTabButtonProps): React.HTMLAttributes<HTMLDivElement> {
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
      startWorkspaceDrag(event.dataTransfer, { tabId: tab.id, tabIds })
      draggedIds.current = tabIds
    },
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(workspaceDragType) || active || hoverTimer.current)
        return
      hoverTimer.current = setTimeout(() => {
        tabs.focus(tab.id)
        hoverTimer.current = null
      }, 600)
    },
    onDragLeave: clearHover,
    onDragEnd: (event) => {
      clearHover()
      detachOutsideWindow(event, tabs, draggedIds.current)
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

function WorkspaceTabLabel({
  tab,
  title,
  tabs,
  group
}: Omit<WorkspaceTabButtonProps, 'onDrop'>): React.JSX.Element {
  const active = group.activeId === tab.id
  return (
    <button
      aria-controls={`panel-${tab.id}`}
      aria-selected={active}
      className={`min-w-0 flex-1 truncate px-3 py-1 text-sm text-foreground ${tab.temporary ? '!italic' : ''}`}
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
      {title}
    </button>
  )
}

function WorkspaceTabButton(props: WorkspaceTabButtonProps): React.JSX.Element {
  const { tab, title, tabs, group } = props
  const active = group.activeId === tab.id
  const [menuOpened, setMenuOpened] = useState(false)
  const { element, pinnedLeft } = usePinnedTabOffset(props)
  const dragHandlers = useWorkspaceTabDrag(props)
  return (
    <WorkspaceTabMenu tab={tab} tabs={tabs} opened={menuOpened} onChange={setMenuOpened}>
      <div
        className={`group/tab relative flex max-w-56 shrink-0 items-center border-r border-foreground-secondary/20 transition-colors hover:bg-foreground-secondary/10 ${tab.pinned ? 'sticky z-10 left-0' : ''} ${tabs.session.selectedIds?.includes(tab.id) ? 'ring-1 ring-inset ring-foreground-secondary/60' : ''} ${active ? 'border-b-2 border-b-foreground bg-background' : 'bg-background-secondary'}`}
        draggable
        {...dragHandlers}
        ref={element}
        style={tab.pinned ? { left: pinnedLeft } : undefined}
        data-pinned-tab={tab.pinned || undefined}
        data-workspace-tab={tab.id}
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
        <WorkspaceTabLabel tab={tab} title={title} tabs={tabs} group={group} />
        {tab.pinned && (
          <PushPinIcon
            aria-label="Pinned tab"
            className="shrink-0 text-foreground-secondary"
            size={14}
          />
        )}
        <TabCloseButton title={title} onClose={() => tabs.close(tab.id)} />
      </div>
    </WorkspaceTabMenu>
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

interface WorkspaceTabStripProps {
  tabs: WorkspaceTabs
  title: (tab: WorkspaceTab) => string
  group: WorkspaceGroup
}

function useWorkspaceTabStrip({ tabs, group }: Omit<WorkspaceTabStripProps, 'title'>): {
  strip: React.RefObject<HTMLDivElement | null>
  preview: TabDropPreviewBounds | null
  groupTabs: WorkspaceTab[]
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
    const drag = readWorkspaceDrag(event.dataTransfer)
    if (!drag) return
    event.preventDefault()
    event.stopPropagation()
    tabs.drop(drag, group.id, beforeId, undefined, event.ctrlKey)
  }
  const handlers: React.HTMLAttributes<HTMLDivElement> = {
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(workspaceDragType)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect =
        event.ctrlKey || event.dataTransfer.effectAllowed === 'copy' ? 'copy' : 'move'
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left + 30) event.currentTarget.scrollLeft -= 20
      else if (event.clientX > bounds.right - 30) event.currentTarget.scrollLeft += 20
      const hovered = (event.target as Element).closest<HTMLElement>('[data-workspace-tab]')
      const target =
        hovered ??
        [...event.currentTarget.querySelectorAll<HTMLElement>('[data-workspace-tab]')].at(-1)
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

export function WorkspaceTabStrip(props: WorkspaceTabStripProps): React.JSX.Element {
  const { tabs, title, group } = props
  const { strip, preview, groupTabs, handlers, drop } = useWorkspaceTabStrip(props)
  return (
    <div
      aria-label="Workspace tabs"
      className="relative flex h-10 shrink-0 overflow-x-auto overflow-y-hidden border-b border-foreground-secondary/20 bg-background-secondary [scrollbar-width:thin]"
      ref={strip}
      role="tablist"
      {...handlers}
    >
      {groupTabs.map((tab) => (
        <WorkspaceTabButton
          key={tab.id}
          tab={tab}
          tabs={tabs}
          title={title(tab)}
          group={group}
          onDrop={drop}
        />
      ))}
      {preview && <TabDropPreview bounds={preview} />}
    </div>
  )
}

function UnsavedTabActions({
  tabs,
  busy,
  onSave
}: {
  tabs: WorkspaceTabs
  busy: boolean
  onSave: () => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={busy}
        onClick={tabs.resolve}
      >
        Cancel
      </Button>
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={busy}
        onClick={() => {
          tabs.pending?.guards.forEach((guard) => guard.discard())
          tabs.pending?.proceed()
          tabs.resolve()
        }}
      >
        Discard
      </Button>
      {tabs.pending?.guards.every((guard) => guard.save) && (
        <Button className="!bg-foreground !text-background" loading={busy} onClick={onSave}>
          Save
        </Button>
      )}
    </Group>
  )
}

function useUnsavedTabSave(tabs: WorkspaceTabs): {
  busy: boolean
  error: string | null
  save: () => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{
    pending: WorkspaceTabs['pending']
    error: string
  } | null>(null)
  const pending = tabs.pending
  const error = failure?.pending === pending ? failure?.error : null
  const save = async (): Promise<void> => {
    if (!pending) return
    setBusy(true)
    setFailure(null)
    try {
      for (const guard of pending.guards) {
        const issue = await guard.save?.()
        if (issue) {
          setFailure({ pending, error: issue })
          return
        }
      }
      pending.proceed()
      tabs.resolve()
    } catch (cause) {
      setFailure({
        pending,
        error: cause instanceof Error ? cause.message : 'Could not save changes.'
      })
    } finally {
      setBusy(false)
    }
  }
  return { busy, error: error ?? null, save }
}

function FloatingWindowModal({ opened }: { opened: boolean }): React.JSX.Element {
  return (
    <Modal
      centered
      opened={opened}
      onClose={() => undefined}
      withCloseButton={false}
      closeOnClickOutside={false}
      closeOnEscape={false}
      title="Opening floating window"
    >
      <Text>Saving the views before opening their window…</Text>
    </Modal>
  )
}

export function UnsavedTabModal({ tabs }: { tabs: WorkspaceTabs }): React.JSX.Element {
  const { busy, error, save } = useUnsavedTabSave(tabs)
  const canSave = tabs.pending?.guards.every((guard) => guard.save)
  return (
    <>
      <FloatingWindowModal opened={tabs.transferring} />
      <Modal
        centered
        closeOnClickOutside={!busy}
        closeOnEscape={!busy}
        onClose={() => {
          if (!busy) tabs.resolve()
        }}
        opened={!!tabs.pending}
        title="Unsaved changes"
        withCloseButton={!busy}
      >
        <Stack>
          <Text>
            {canSave
              ? 'Save changes before closing or replacing this tab?'
              : 'Discard the unsaved draft before closing or replacing this tab?'}
          </Text>
          {error && <Text role="alert">{error}</Text>}
          <UnsavedTabActions tabs={tabs} busy={busy} onSave={() => void save()} />
        </Stack>
      </Modal>
    </>
  )
}

function useTabSupportingPanel(active: boolean): SupportingPanelControls | null {
  const parent = useContext(SupportingPanelContext)
  const panel = useRef<SupportingPanelContent | null>(null)
  const activeRef = useRef(active)
  useLayoutEffect(() => {
    activeRef.current = active
  }, [active])
  useEffect(() => {
    if (!active) return
    if (panel.current) parent?.replace(panel.current)
    else parent?.clear()
  }, [active, parent?.replace, parent?.clear])
  return useMemo(
    () =>
      parent
        ? {
            show: (content) => {
              panel.current = content
              if (activeRef.current) parent.show(content)
            },
            replace: (content) => {
              panel.current = content
              if (activeRef.current) parent.replace(content)
            },
            clear: () => {
              panel.current = null
              if (activeRef.current) parent.clear()
            }
          }
        : null,
    [parent?.show, parent?.replace, parent?.clear]
  )
}

function useTabControls(
  tab: WorkspaceTab,
  tabs: WorkspaceTabs,
  active: boolean,
  inner = false
): TabControls {
  const setValue = useCallback<TabControls['setValue']>(
    (key, value) => {
      tabs.setSession((current) => {
        const target = current.tabs.find(({ id }) => id === tab.id)
        if (!target) return current
        const values = inner ? (target.innerView?.values ?? {}) : target.values
        const next = typeof value === 'function' ? value(values[key]) : value
        if (Object.is(next, values[key])) return current
        return {
          ...current,
          tabs: current.tabs.map((item) =>
            item.id === tab.id
              ? inner && item.innerView
                ? { ...item, innerView: { ...item.innerView, values: { ...values, [key]: next } } }
                : { ...item, values: { ...values, [key]: next } }
              : item
          )
        }
      })
    },
    [tab.id, tabs.setSession, inner]
  )
  const registerGuard = useCallback<TabControls['registerGuard']>(
    (key, guard) => tabs.registerGuard(tab.id, inner ? `inner:${key}` : key, guard),
    [tab.id, tabs.registerGuard, inner]
  )
  return useMemo(
    () => ({
      active,
      values: inner ? (tab.innerView?.values ?? {}) : tab.values,
      setValue,
      registerGuard
    }),
    [active, tab.values, tab.innerView?.values, setValue, registerGuard, inner]
  )
}

export function WorkspaceTabPane({
  tab,
  tabs,
  children,
  style,
  inner = false
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  children: React.ReactNode
  style: React.CSSProperties
  inner?: boolean
}): React.JSX.Element {
  const active =
    workspaceGroups(tabs.session.layout).find(({ id }) => id === tab.groupId)?.activeId ===
      tab.id &&
    (!tabs.session.maximizedGroupId || tabs.session.maximizedGroupId === tab.groupId)
  const focused =
    activeTabId(tabs.session) === tab.id &&
    (inner ? tabs.session.innerFocusedId === tab.id : tabs.session.innerFocusedId !== tab.id)
  const supportingPanel = useTabSupportingPanel(focused)
  const controls = useTabControls(tab, tabs, active, inner)
  const pane = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  useEffect(() => {
    if (!active || !pane.current || restored.current) return
    pane.current.scrollTop =
      typeof controls.values.scrollTop === 'number' ? controls.values.scrollTop : 0
    restored.current = true
  }, [active, controls.values.scrollTop])
  return (
    <TabContext.Provider value={controls}>
      <SupportingPanelContext.Provider value={supportingPanel}>
        <div
          aria-labelledby={`tab-${tab.id}`}
          className="absolute min-h-0 min-w-0 overflow-auto bg-background p-6"
          data-workspace-group={tab.groupId}
          style={style}
          onFocusCapture={() => {
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          onPointerDownCapture={() => {
            if (!focused) tabs.focusView(tab.id, inner)
          }}
          hidden={!active}
          id={`panel-${tab.id}${inner ? '-inner' : ''}`}
          ref={pane}
          role="tabpanel"
          tabIndex={0}
          onScroll={(event) => {
            if (event.target === event.currentTarget)
              controls.setValue('scrollTop', event.currentTarget.scrollTop)
          }}
        >
          {children}
        </div>
      </SupportingPanelContext.Provider>
    </TabContext.Provider>
  )
}
