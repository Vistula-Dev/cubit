import { savedFlag, savedNumber } from '../../utils/savedValues'
import { ActionIcon, Group, Tooltip } from '@mantine/core'
import { SidebarSimpleIcon, SquaresFourIcon, TerminalWindowIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { TerminalPanel } from '../terminal/TerminalPanel'
import type { TerminalScope } from '../../../../shared/terminal'
import {
  SupportingPanelContext,
  type SupportingPanelSection
} from '../workbench/supportingPanelContext'
import { useSupportingTabs } from './useSupportingTabs'
import { useSavedState } from '../../utils/useSavedState'
import { TopMenus } from './TopMenus'
import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'
const isMac = navigator.platform.startsWith('Mac')
const minimumNavigationWidth = 224
const minimumSupportWidth = 160
const minimumTerminalHeight = 120

interface WorkbenchLayoutProps {
  children: React.ReactNode
  navigation: React.ReactNode
  context: string
  supportingContextKey?: string
  supportingSections?: SupportingPanelSection[]
  terminalScope?: TerminalScope
  hasContent: boolean
}

function SupportingPanel({
  column,
  children,
  hidden
}: {
  column: number
  children: React.ReactNode
  hidden: boolean
}): React.JSX.Element {
  return (
    <aside
      aria-label="Supporting panel"
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary p-4"
      style={{ gridColumn: column, gridRow: '1 / -1', display: hidden ? 'none' : undefined }}
    >
      {children}
    </aside>
  )
}

function PanelToggle({
  active,
  icon,
  label,
  onClick,
  disabled
}: {
  active: boolean
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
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
        ? (layout.current?.clientHeight ?? 800) - 8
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

function TitleBarControls({
  navigationOpen,
  supportOpen,
  terminalOpen,
  terminalAvailable,
  onToggleNavigation,
  onToggleSupport,
  onToggleTerminal
}: {
  navigationOpen: boolean
  supportOpen: boolean
  terminalOpen: boolean
  terminalAvailable: boolean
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
        disabled={!terminalAvailable}
        icon={<TerminalWindowIcon aria-hidden size={18} />}
        label={`${terminalOpen ? 'Hide' : 'Show'} terminal panel (Ctrl+\`)`}
        onClick={onToggleTerminal}
      />
    </Group>
  )
}

function TitleBar({
  context,
  ...controls
}: {
  context: string
} & React.ComponentProps<typeof TitleBarControls>): React.JSX.Element {
  return (
    <header
      aria-label="Window title bar"
      className="relative flex h-9 shrink-0 items-center border-b border-foreground-secondary/20 bg-background-secondary px-2 select-none [app-region:drag]"
      style={{ paddingLeft: isMac ? 80 : 8, paddingRight: isMac ? 8 : 140 }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden text-foreground-secondary">
        <SquaresFourIcon aria-hidden className="shrink-0 text-foreground" size={18} />
        <TopMenus />
      </div>
      <div
        aria-label={`Workspace: ${context}`}
        className="absolute left-1/2 w-64 max-w-[30vw] -translate-x-1/2 truncate rounded-sm border border-foreground-secondary/20 bg-background px-3 py-0.5 text-center text-xs text-foreground-secondary hover:text-foreground [app-region:no-drag]"
      >
        Cubit · {context}
      </div>
      <TitleBarControls {...controls} />
    </header>
  )
}

export function WorkbenchLayout({
  children,
  navigation,
  context,
  supportingContextKey = context,
  hasContent,
  terminalScope,
  supportingSections = []
}: WorkbenchLayoutProps): React.JSX.Element {
  const layout = useRef<HTMLDivElement>(null)
  const [layoutHeight, setLayoutHeight] = useState(800)
  useEffect(() => {
    const element = layout.current
    if (!element) return
    const observer = new ResizeObserver(() => setLayoutHeight(element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const [navigationOpen, setNavigationOpen] = useSavedState(
    'workspace-navigationOpen',
    savedFlag,
    true
  )
  const [supportOpen, setSupportOpen] = useSavedState('workspace-supportOpen', savedFlag, true)
  const [terminalOpen, setTerminalOpen] = useSavedState('workspace-terminalOpen', savedFlag, false)
  const [navigationWidth, setNavigationWidth] = useSavedState(
    'workspace-navigationWidth',
    savedNumber,
    minimumNavigationWidth
  )
  const [supportWidth, setSupportWidth] = useSavedState('workspace-supportWidth', savedNumber, 288)
  const [terminalMaximized, setTerminalMaximized] = useSavedState(
    'workspace-terminalMaximized',
    savedFlag,
    false
  )
  const closeTerminal = useCallback(() => setTerminalOpen(false), [setTerminalOpen])
  const panelVisible = terminalOpen && !!terminalScope
  const toggleNavigation = (): void => setNavigationOpen((current) => !current)
  const toggleSupport = (): void => setSupportOpen((current) => !current)
  const toggleTerminal = (): void => setTerminalOpen((current) => !current)
  useWorkbenchCommands([
    { id: 'view.navigation', checked: navigationOpen, run: toggleNavigation },
    { id: 'view.support', checked: supportOpen, run: toggleSupport },
    { id: 'view.terminal', checked: panelVisible, enabled: !!terminalScope, run: toggleTerminal }
  ])
  const [terminalHeight, setTerminalHeight] = useSavedState(
    'workspace-terminalHeight',
    savedNumber,
    192
  )
  const { controls, tabs } = useSupportingTabs(supportingContextKey, supportingSections, () =>
    setSupportOpen(true)
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.repeat || event.shiftKey) return
      if (
        event.code === 'KeyB' &&
        (isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
      ) {
        event.preventDefault()
        if (event.altKey) toggleSupport()
        else toggleNavigation()
      } else if (
        !event.altKey &&
        ((event.code === 'Backquote' && event.ctrlKey && !event.metaKey) ||
          (event.code === 'KeyJ' &&
            (isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)))
      ) {
        event.preventDefault()
        if (terminalScope) toggleTerminal()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <SupportingPanelContext.Provider value={controls}>
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <TitleBar
          context={context}
          navigationOpen={navigationOpen}
          onToggleNavigation={toggleNavigation}
          onToggleSupport={toggleSupport}
          onToggleTerminal={toggleTerminal}
          supportOpen={supportOpen}
          terminalOpen={panelVisible}
          terminalAvailable={!!terminalScope}
        />
        <div
          className="relative grid min-h-0 flex-1 gap-1 overflow-hidden p-1"
          ref={layout}
          style={{
            gridTemplateColumns: `${navigationOpen ? `${navigationWidth}px ` : ''}minmax(0, 1fr)${supportOpen ? ` ${supportWidth}px` : ''}`,
            gridTemplateRows: panelVisible
              ? terminalMaximized
                ? '0px minmax(0, 1fr)'
                : `minmax(0, 1fr) ${terminalHeight}px`
              : 'minmax(0, 1fr)'
          }}
        >
          <div
            className="row-span-2 flex min-h-0 [&>aside]:w-full"
            style={{ display: navigationOpen ? undefined : 'none' }}
          >
            {navigation}
          </div>
          <section
            className={`row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border ${hasContent ? 'border-foreground-secondary/20 bg-background' : 'border-transparent'}`}
            style={{ gridColumn: navigationOpen ? 2 : 1 }}
          >
            {children}
          </section>
          <SupportingPanel column={navigationOpen ? 3 : 2} hidden={!supportOpen}>
            {tabs}
          </SupportingPanel>
          <div
            className="min-h-0 overflow-hidden"
            style={{
              gridColumn: navigationOpen ? 2 : 1,
              gridRow: 2,
              display: panelVisible ? undefined : 'none'
            }}
          >
            <TerminalPanel
              scope={terminalScope}
              open={panelVisible}
              maximized={terminalMaximized}
              onClose={closeTerminal}
              onOpen={() => setTerminalOpen(true)}
              onMaximize={() => setTerminalMaximized((current) => !current)}
            />
          </div>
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
            onSizeChange={(height) => {
              const available = layout.current?.clientHeight ?? 800
              setTerminalMaximized(height >= available - 40)
              if (height < available - 40) setTerminalHeight(height)
            }}
            open={panelVisible}
            otherWidth={0}
            side="bottom"
            size={panelVisible && terminalMaximized ? layoutHeight - 8 : terminalHeight}
            style={{
              visibility: terminalScope ? undefined : 'hidden',
              left: navigationOpen ? navigationWidth + 4 : 4,
              right: supportOpen ? supportWidth + 4 : 4
            }}
          />
        </div>
      </div>
    </SupportingPanelContext.Provider>
  )
}
