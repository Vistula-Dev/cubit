import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import {
  ChatCircleTextIcon,
  SidebarSimpleIcon,
  SquaresFourIcon,
  TerminalWindowIcon,
  XIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import ProviderSettings from './ProviderSettings'

type WorkbenchView = 'conversations' | 'workspace'
const isMac = navigator.platform.startsWith('Mac')

interface WorkbenchLayoutProps {
  children: React.ReactNode
  context: string
  currentView: WorkbenchView
  onOpenConversations: () => void
  onOpenWorkspace: () => void
}

function NavigationButton({
  active,
  children,
  icon,
  onClick
}: {
  active: boolean
  children: React.ReactNode
  icon: React.ReactNode
  onClick: () => void
}): React.JSX.Element {
  return (
    <Button
      className={`justify-start ${
        active
          ? '!bg-background !text-foreground'
          : '!text-foreground-secondary hover:!bg-background'
      }`}
      fullWidth
      leftSection={icon}
      onClick={onClick}
      variant="subtle"
    >
      {children}
    </Button>
  )
}

function WorkbenchNavigation({
  context,
  currentView,
  onOpenConversations,
  onOpenWorkspace
}: Omit<WorkbenchLayoutProps, 'children'>): React.JSX.Element {
  return (
    <aside
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary p-3"
      style={{ gridRow: '1 / -1' }}
    >
      <Text fw={700} px="xs" py="sm">
        ai-agile
      </Text>
      <Stack gap="xs" mt="md">
        <NavigationButton
          active={currentView === 'workspace'}
          icon={<SquaresFourIcon aria-hidden size={18} />}
          onClick={onOpenWorkspace}
        >
          Workspace
        </NavigationButton>
        <NavigationButton
          active={currentView === 'conversations'}
          icon={<ChatCircleTextIcon aria-hidden size={18} />}
          onClick={onOpenConversations}
        >
          Chat
        </NavigationButton>
      </Stack>
      <Text c="dimmed" mt="xl" px="xs" size="xs" tt="uppercase">
        Context
      </Text>
      <button
        aria-label="Open current workspace context"
        className="mt-2 truncate rounded-sm bg-background px-3 py-2 text-left text-sm"
        onClick={onOpenWorkspace}
        type="button"
      >
        {context}
      </button>
      <div className="mt-auto">
        <ProviderSettings />
      </div>
    </aside>
  )
}

function SupportingPanel({ column }: { column: number }): React.JSX.Element {
  return (
    <aside
      aria-label="Supporting panel"
      className="min-h-0 overflow-auto rounded-sm border border-foreground-secondary/20 bg-background-secondary p-4"
      style={{ gridColumn: column, gridRow: '1 / -1' }}
    >
      <Text fw={600}>Supporting panel</Text>
      <Text c="dimmed" mt="xs" size="sm">
        Select something in the workspace to see related details here.
      </Text>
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
  context,
  currentView,
  onOpenConversations,
  onOpenWorkspace
}: WorkbenchLayoutProps): React.JSX.Element {
  const layout = useRef<HTMLDivElement>(null)
  const [navigationOpen, setNavigationOpen] = useState(true)
  const [supportOpen, setSupportOpen] = useState(true)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [navigationWidth, setNavigationWidth] = useState(224)
  const [supportWidth, setSupportWidth] = useState(288)
  const [terminalHeight, setTerminalHeight] = useState(192)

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

  const clamp = (value: number, min: number, max: number): number =>
    Math.min(Math.max(value, min), max)
  const resizeNavigation = (value: number): void => {
    if (value < 120) {
      setNavigationOpen(false)
      return
    }
    const max = Math.max(
      160,
      (layout.current?.clientWidth ?? 1200) - (supportOpen ? supportWidth : 0) - 320
    )
    setNavigationWidth(clamp(value, 160, max))
  }
  const resizeSupport = (value: number): void => {
    if (value < 120) {
      setSupportOpen(false)
      return
    }
    const max = Math.max(
      160,
      (layout.current?.clientWidth ?? 1200) - (navigationOpen ? navigationWidth : 0) - 320
    )
    setSupportWidth(clamp(value, 160, max))
  }
  const resizeTerminal = (value: number): void => {
    if (value < 80) {
      setTerminalOpen(false)
      return
    }
    const max = Math.max(120, (layout.current?.clientHeight ?? 800) - 160)
    setTerminalHeight(clamp(value, 120, max))
  }

  return (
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
        {navigationOpen && (
          <WorkbenchNavigation
            context={context}
            currentView={currentView}
            onOpenConversations={onOpenConversations}
            onOpenWorkspace={onOpenWorkspace}
          />
        )}
        <section
          className="row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background"
          style={{ gridColumn: navigationOpen ? 2 : 1 }}
        >
          <WorkbenchHeader context={context} />
          <section className="min-h-0 flex-1 overflow-auto p-6">{children}</section>
        </section>
        {supportOpen && <SupportingPanel column={navigationOpen ? 3 : 2} />}
        {terminalOpen && (
          <div style={{ gridColumn: navigationOpen ? 2 : 1, gridRow: 2 }}>
            <TerminalPanel onClose={() => setTerminalOpen(false)} />
          </div>
        )}
        {navigationOpen && (
          <ResizeHandle
            label="Resize left side bar"
            onResize={(x) =>
              resizeNavigation(x - (layout.current?.getBoundingClientRect().left ?? 0) - 4)
            }
            onStep={(step) => resizeNavigation(navigationWidth + step)}
            style={{ left: navigationWidth + 2, top: 4, bottom: 4 }}
            value={navigationWidth}
            vertical
          />
        )}
        {supportOpen && (
          <ResizeHandle
            label="Resize right side bar"
            onResize={(x) =>
              resizeSupport((layout.current?.getBoundingClientRect().right ?? 0) - x - 4)
            }
            onStep={(step) => resizeSupport(supportWidth - step)}
            style={{ right: supportWidth + 2, top: 4, bottom: 4 }}
            value={supportWidth}
            vertical
          />
        )}
        {terminalOpen && (
          <ResizeHandle
            label="Resize terminal panel"
            onResize={(_, y) =>
              resizeTerminal((layout.current?.getBoundingClientRect().bottom ?? 0) - y - 4)
            }
            onStep={(step) => resizeTerminal(terminalHeight - step)}
            style={{
              left: navigationOpen ? navigationWidth + 4 : 4,
              right: supportOpen ? supportWidth + 4 : 4,
              bottom: terminalHeight + 2
            }}
            value={terminalHeight}
            vertical={false}
          />
        )}
      </div>
    </div>
  )
}
