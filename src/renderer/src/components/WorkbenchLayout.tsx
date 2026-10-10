import { ActionIcon, Group, Stack, Text, Tooltip } from '@mantine/core'
import {
  SidebarSimpleIcon,
  SquaresFourIcon,
  TerminalWindowIcon,
  XIcon
} from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SupportingPanelContext, type SupportingPanelContent } from './supportingPanelContext'
const isMac = navigator.platform.startsWith('Mac')
const minimumNavigationWidth = 224
const minimumSupportWidth = 160
const minimumTerminalHeight = 120

interface WorkbenchLayoutProps {
  children: React.ReactNode
  navigation: React.ReactNode
  context: string
  onOpenWorkspace: () => void
}

function SupportingPanel({
  column,
  panel
}: {
  column: number
  panel: SupportingPanelContent | null
}): React.JSX.Element {
  return (
    <aside
      aria-label="Supporting panel"
      className="min-h-0 overflow-x-hidden overflow-y-auto rounded-sm border border-foreground-secondary/20 bg-background-secondary p-4"
      style={{ gridColumn: column, gridRow: '1 / -1' }}
    >
      <Text fw={600}>{panel?.title ?? 'Supporting panel'}</Text>
      {panel ? (
        <div className="mt-3 min-w-0">{panel.content}</div>
      ) : (
        <Text c="dimmed" mt="xs" size="sm">
          Select something in the workspace to see related details here.
        </Text>
      )}
    </aside>
  )
}

function TerminalPanel({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <section
      aria-label="Terminal panel"
      className="h-full overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary"
    >
      <Group className="border-b border-foreground-secondary/20 px-4 py-2" justify="space-between">
        <Group gap="xs">
          <TerminalWindowIcon aria-hidden size={17} />
          <Text fw={600} size="sm">
            Terminal
          </Text>
        </Group>
        <ActionIcon
          aria-label="Hide terminal panel"
          className="!text-foreground-secondary hover:!bg-background"
          onClick={onClose}
          variant="subtle"
        >
          <XIcon aria-hidden size={16} />
        </ActionIcon>
      </Group>
      <Text c="dimmed" p="md" size="sm">
        No terminal session is open.
      </Text>
    </section>
  )
}

function PanelToggle({
  active,
  icon,
  label,
  onClick
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-pressed={active}
        className={
          active
            ? '!bg-background !text-foreground'
            : '!text-foreground-secondary hover:!bg-background'
        }
        onClick={onClick}
        variant="subtle"
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}

function ResizeHandle({
  label,
  onResize,
  onStep,
  vertical,
  value,
  style
}: {
  label: string
  onResize: (x: number, y: number) => void
  onStep: (step: number) => void
  vertical: boolean
  value: number
  style: React.CSSProperties
}): React.JSX.Element {
  return (
    <div
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      className={`absolute z-10 touch-none hover:bg-foreground-secondary/40 ${vertical ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'}`}
      onKeyDown={(event) => {
        const step = vertical
          ? event.key === 'ArrowRight'
            ? 16
            : event.key === 'ArrowLeft'
              ? -16
              : 0
          : event.key === 'ArrowDown'
            ? 16
            : event.key === 'ArrowUp'
              ? -16
              : 0
        if (!step) return
        event.preventDefault()
        onStep(step)
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          onResize(event.clientX, event.clientY)
      }}
      role="separator"
      style={style}
      tabIndex={0}
    />
  )
}

interface PanelResizeHandleProps {
  side: 'left' | 'right' | 'bottom'
  open: boolean
  size: number
  minimumSize: number
  otherWidth: number
  layout: React.RefObject<HTMLDivElement | null>
  onOpenChange: (open: boolean) => void
  onSizeChange: (size: number) => void
  style: React.CSSProperties
}

function PanelResizeHandle({
  side,
  open,
  size,
  minimumSize,
  otherWidth,
  layout,
  onOpenChange,
  onSizeChange,
  style
}: PanelResizeHandleProps): React.JSX.Element {
  const resize = (value: number): void => {
    if (value < minimumSize / 2) {
      onOpenChange(false)
      return
    }
    const available =
      side === 'bottom'
        ? (layout.current?.clientHeight ?? 800) - 160
        : (layout.current?.clientWidth ?? 1200) - otherWidth - 320
    onOpenChange(true)
    onSizeChange(Math.min(Math.max(value, minimumSize), Math.max(minimumSize, available)))
  }
  return (
    <ResizeHandle
      label={side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`}
      onResize={(x, y) => {
        const bounds = layout.current?.getBoundingClientRect()
        const distance =
          side === 'bottom'
            ? (bounds?.bottom ?? 0) - y
            : side === 'left'
              ? x - (bounds?.left ?? 0)
              : (bounds?.right ?? 0) - x
        resize(distance - 4)
      }}
      onStep={(step) => {
        const change = side === 'left' ? step : -step
        resize(open ? size + change : change > 0 ? minimumSize : 0)
      }}
      style={{ ...style, [side]: open ? size + 2 : 2 }}
      value={open ? size : 0}
      vertical={side !== 'bottom'}
    />
  )
}

function WorkbenchHeader({ context }: { context: string }): React.JSX.Element {
  return (
    <header className="flex shrink-0 items-end border-b border-foreground-secondary/20 bg-background-secondary px-5 pt-3">
      <Stack gap={4}>
        <Text c="dimmed" size="xs">
          Workspace / {context}
        </Text>
        <Text className="border-b-2 border-foreground pb-2" fw={600} size="sm">
          Overview
        </Text>
      </Stack>
    </header>
  )
}

function TitleBarControls({
  navigationOpen,
  supportOpen,
  terminalOpen,
  onToggleNavigation,
  onToggleSupport,
  onToggleTerminal
}: {
  navigationOpen: boolean
  supportOpen: boolean
  terminalOpen: boolean
  onToggleNavigation: () => void
  onToggleSupport: () => void
  onToggleTerminal: () => void
}): React.JSX.Element {
  return (
    <Group className="[app-region:no-drag]" gap={2}>
      <PanelToggle
        active={navigationOpen}
        icon={<SidebarSimpleIcon aria-hidden size={18} />}
        label={`${navigationOpen ? 'Hide' : 'Show'} left side bar (${isMac ? '⌘B' : 'Ctrl+B'})`}
        onClick={onToggleNavigation}
      />
      <PanelToggle
        active={supportOpen}
        icon={<SidebarSimpleIcon aria-hidden className="rotate-180" size={18} />}
        label={`${supportOpen ? 'Hide' : 'Show'} right side bar (${isMac ? '⌥⌘B' : 'Ctrl+Alt+B'})`}
        onClick={onToggleSupport}
      />
      <PanelToggle
        active={terminalOpen}
        icon={<TerminalWindowIcon aria-hidden size={18} />}
        label={`${terminalOpen ? 'Hide' : 'Show'} terminal panel (Ctrl+\`)`}
        onClick={onToggleTerminal}
      />
    </Group>
  )
}

function TitleBar({
  context,
  onOpenWorkspace,
  ...controls
}: {
  context: string
  onOpenWorkspace: () => void
} & React.ComponentProps<typeof TitleBarControls>): React.JSX.Element {
  return (
    <header
      aria-label="Window title bar"
      className="relative flex h-9 shrink-0 items-center border-b border-foreground-secondary/20 bg-background-secondary px-2 select-none [app-region:drag]"
      style={{ paddingLeft: isMac ? 80 : 8, paddingRight: isMac ? 8 : 140 }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden text-foreground-secondary">
        <SquaresFourIcon aria-hidden className="shrink-0 text-foreground" size={18} />
        <nav aria-hidden className="hidden items-center gap-3 text-xs xl:flex">
          {['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Help'].map((label) => (
            <span key={label}>{label}</span>
          ))}
        </nav>
      </div>
      <button
        aria-label={`Open workspace: ${context}`}
        className="absolute left-1/2 w-64 max-w-[30vw] -translate-x-1/2 truncate rounded-sm border border-foreground-secondary/20 bg-background px-3 py-0.5 text-center text-xs text-foreground-secondary hover:text-foreground [app-region:no-drag]"
        onClick={onOpenWorkspace}
        type="button"
      >
        ai-agile · {context}
      </button>
      <TitleBarControls {...controls} />
    </header>
  )
}

export default function WorkbenchLayout({
  children,
  navigation,
  context,
  onOpenWorkspace
}: WorkbenchLayoutProps): React.JSX.Element {
  const layout = useRef<HTMLDivElement>(null)
  const [navigationOpen, setNavigationOpen] = useState(true)
  const [supportOpen, setSupportOpen] = useState(true)
  const [supportPanel, setSupportPanel] = useState<SupportingPanelContent | null>(null)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [navigationWidth, setNavigationWidth] = useState(minimumNavigationWidth)
  const [supportWidth, setSupportWidth] = useState(288)
  const [terminalHeight, setTerminalHeight] = useState(192)
  const showSupportingPanel = useCallback((panel: SupportingPanelContent): void => {
    setSupportPanel(panel)
    setSupportOpen(true)
  }, [])
  const replaceSupportingPanel = useCallback((panel: SupportingPanelContent): void => {
    setSupportPanel(panel)
  }, [])
  const clearSupportingPanel = useCallback((): void => setSupportPanel(null), [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || event.shiftKey) return
      if (
        event.code === 'KeyB' &&
        (isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
      ) {
        event.preventDefault()
        if (event.altKey) setSupportOpen((current) => !current)
        else setNavigationOpen((current) => !current)
      } else if (
        !event.altKey &&
        ((event.code === 'Backquote' && event.ctrlKey && !event.metaKey) ||
          (event.code === 'KeyJ' &&
            (isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)))
      ) {
        event.preventDefault()
        setTerminalOpen((current) => !current)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <SupportingPanelContext.Provider
      value={{
        show: showSupportingPanel,
        replace: replaceSupportingPanel,
        clear: clearSupportingPanel
      }}
    >
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <TitleBar
          context={context}
          navigationOpen={navigationOpen}
          onOpenWorkspace={onOpenWorkspace}
          onToggleNavigation={() => setNavigationOpen((current) => !current)}
          onToggleSupport={() => setSupportOpen((current) => !current)}
          onToggleTerminal={() => setTerminalOpen((current) => !current)}
          supportOpen={supportOpen}
          terminalOpen={terminalOpen}
        />
        <div
          className="relative grid min-h-0 flex-1 gap-1 overflow-hidden p-1"
          ref={layout}
          style={{
            gridTemplateColumns: `${navigationOpen ? `${navigationWidth}px ` : ''}minmax(0, 1fr)${supportOpen ? ` ${supportWidth}px` : ''}`,
            gridTemplateRows: terminalOpen ? `minmax(0, 1fr) ${terminalHeight}px` : 'minmax(0, 1fr)'
          }}
        >
          {navigationOpen && navigation}
          <section
            className="row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background"
            style={{ gridColumn: navigationOpen ? 2 : 1 }}
          >
            <WorkbenchHeader context={context} />
            <section className="min-h-0 flex-1 overflow-auto p-6">{children}</section>
          </section>
          {supportOpen && <SupportingPanel column={navigationOpen ? 3 : 2} panel={supportPanel} />}
          {terminalOpen && (
            <div style={{ gridColumn: navigationOpen ? 2 : 1, gridRow: 2 }}>
              <TerminalPanel onClose={() => setTerminalOpen(false)} />
            </div>
          )}
          <PanelResizeHandle
            layout={layout}
            minimumSize={minimumNavigationWidth}
            onOpenChange={setNavigationOpen}
            onSizeChange={setNavigationWidth}
            open={navigationOpen}
            otherWidth={supportOpen ? supportWidth : 0}
            side="left"
            size={navigationWidth}
            style={{ top: 4, bottom: 4 }}
          />
          <PanelResizeHandle
            layout={layout}
            minimumSize={minimumSupportWidth}
            onOpenChange={setSupportOpen}
            onSizeChange={setSupportWidth}
            open={supportOpen}
            otherWidth={navigationOpen ? navigationWidth : 0}
            side="right"
            size={supportWidth}
            style={{ top: 4, bottom: 4 }}
          />
          <PanelResizeHandle
            layout={layout}
            minimumSize={minimumTerminalHeight}
            onOpenChange={setTerminalOpen}
            onSizeChange={setTerminalHeight}
            open={terminalOpen}
            otherWidth={0}
            side="bottom"
            size={terminalHeight}
            style={{
              left: navigationOpen ? navigationWidth + 4 : 4,
              right: supportOpen ? supportWidth + 4 : 4
            }}
          />
        </div>
      </div>
    </SupportingPanelContext.Provider>
  )
}
