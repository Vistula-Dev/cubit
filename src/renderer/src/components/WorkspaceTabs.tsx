import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core'
import { XIcon } from '@phosphor-icons/react'
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { WorkspaceTab } from '../models/workspaceTabs'
import { TabContext, type TabControls } from './tabContext'
import {
  SupportingPanelContext,
  type SupportingPanelContent,
  type SupportingPanelControls
} from './supportingPanelContext'
import type { WorkspaceTabs } from './useWorkspaceTabs'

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

function WorkspaceTabButton({
  tab,
  title,
  tabs
}: {
  tab: WorkspaceTab
  title: string
  tabs: WorkspaceTabs
}): React.JSX.Element {
  const active = tabs.session.activeId === tab.id
  return (
    <div
      className={`group/tab flex max-w-56 shrink-0 items-center border-r border-foreground-secondary/20 transition-colors hover:bg-foreground-secondary/10 ${active ? 'border-b-2 border-b-foreground bg-background' : 'bg-background-secondary'}`}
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
      <button
        aria-controls={`panel-${tab.id}`}
        aria-selected={active}
        className={`min-w-0 flex-1 truncate px-3 py-2 text-sm text-foreground ${tab.temporary ? '!italic' : ''}`}
        id={`tab-${tab.id}`}
        onClick={() => tabs.focus(tab.id)}
        onDoubleClick={() => tabs.promote(tab.id)}
        role="tab"
        tabIndex={active ? 0 : -1}
        title={title}
        type="button"
      >
        {title}
      </button>
      <TabCloseButton title={title} onClose={() => tabs.close(tab.id)} />
    </div>
  )
}

export function WorkspaceTabStrip({
  tabs,
  title
}: {
  tabs: WorkspaceTabs
  title: (tab: WorkspaceTab) => string
}): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tabs.session.activeId])
  return (
    <div
      aria-label="Workspace tabs"
      className="flex shrink-0 overflow-x-auto border-b border-foreground-secondary/20 bg-background-secondary"
      ref={strip}
      role="tablist"
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || event.altKey) return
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
      }}
    >
      {tabs.session.tabs.map((tab) => (
        <WorkspaceTabButton key={tab.id} tab={tab} tabs={tabs} title={title(tab)} />
      ))}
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

export function UnsavedTabModal({ tabs }: { tabs: WorkspaceTabs }): React.JSX.Element {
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
  const canSave = pending?.guards.every((guard) => guard.save)
  return (
    <Modal
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      onClose={() => {
        if (!busy) tabs.resolve()
      }}
      opened={!!pending}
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

function useTabControls(tab: WorkspaceTab, tabs: WorkspaceTabs, active: boolean): TabControls {
  const setValue = useCallback<TabControls['setValue']>(
    (key, value) => {
      tabs.setSession((current) => {
        const target = current.tabs.find(({ id }) => id === tab.id)
        if (!target) return current
        const next = typeof value === 'function' ? value(target.values[key]) : value
        if (Object.is(next, target.values[key])) return current
        return {
          ...current,
          tabs: current.tabs.map((item) =>
            item.id === tab.id ? { ...item, values: { ...item.values, [key]: next } } : item
          )
        }
      })
    },
    [tab.id, tabs.setSession]
  )
  const registerGuard = useCallback<TabControls['registerGuard']>(
    (key, guard) => tabs.registerGuard(tab.id, key, guard),
    [tab.id, tabs.registerGuard]
  )
  return useMemo(
    () => ({ active, values: tab.values, setValue, registerGuard }),
    [active, tab.values, setValue, registerGuard]
  )
}

export function WorkspaceTabPane({
  tab,
  tabs,
  children
}: {
  tab: WorkspaceTab
  tabs: WorkspaceTabs
  children: React.ReactNode
}): React.JSX.Element {
  const active = tabs.session.activeId === tab.id
  const supportingPanel = useTabSupportingPanel(active)
  const controls = useTabControls(tab, tabs, active)
  const pane = useRef<HTMLDivElement>(null)
  const restored = useRef(false)
  useEffect(() => {
    if (!active || !pane.current || restored.current) return
    pane.current.scrollTop = typeof tab.values.scrollTop === 'number' ? tab.values.scrollTop : 0
    restored.current = true
  }, [active, tab.values.scrollTop])
  return (
    <TabContext.Provider value={controls}>
      <SupportingPanelContext.Provider value={supportingPanel}>
        <div
          aria-labelledby={`tab-${tab.id}`}
          className="min-h-0 flex-1 overflow-auto p-6"
          hidden={!active}
          id={`panel-${tab.id}`}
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
