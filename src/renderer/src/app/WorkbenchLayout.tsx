import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { globalTerminalCommand } from '../components/terminal/terminalShortcuts'
import { useTerminalShells } from '../components/terminal/useTerminalShells'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import { workbenchCommands } from '../components/workbench/WorkbenchCommands'
import type { WindowStateAccess } from '../components/workbench/useWorkbenchTabs'
import type { TerminalScope } from '../../../shared/terminal'
import {
  SupportingPanelContext,
  SupportingPanelVisible,
  type SupportingPanelSection
} from '../components/workbench/supportingPanelContext'
import { PanelResizeHandles } from './PanelResizeHandles'
import { TitleBar } from './TitleBar'
import { useSupportingTabs } from './useSupportingTabs'
import { fitPanels, useWorkbenchPanels, type WorkbenchPanels } from './useWorkbenchPanels'

const TerminalPanel = lazy(() =>
  import('../components/terminal/TerminalPanel').then(({ TerminalPanel }) => ({
    default: TerminalPanel
  }))
)

function TerminalBootstrap({
  scope,
  onStart
}: {
  scope?: TerminalScope
  onStart: (selectShell: boolean) => void
}): null {
  const { shells } = useTerminalShells()
  useWorkbenchCommands([
    { id: 'terminal.new', enabled: !!scope && !!shells.length, run: () => onStart(false) },
    { id: 'terminal.shell', enabled: !!scope && !!shells.length, run: () => onStart(true) }
  ])
  useEffect(() => {
    const handle = (event: KeyboardEvent): void => {
      if (!scope || event.altKey) return
      const command = globalTerminalCommand(event)
      if (!command) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!(event.repeat && command === 'view.terminal')) workbenchCommands.execute(command)
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [scope])
  return null
}

interface WorkbenchLayoutProps {
  children: React.ReactNode
  navigation: React.ReactNode
  context: string
  supportingContextKey?: string
  supportingSections?: SupportingPanelSection[]
  terminalScope?: TerminalScope
  hasContent: boolean
  windowState: WindowStateAccess
  /** False while the saved panels of this window are still loading. */
  restored: boolean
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
      data-window-region="support"
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 surface-secondary p-4"
      style={{ gridColumn: column, gridRow: '1 / -1', display: hidden ? 'none' : undefined }}
    >
      {children}
    </aside>
  )
}

function TerminalRow({
  terminal,
  scope,
  column,
  windowState
}: {
  terminal: WorkbenchPanels['terminal']
  windowState: WindowStateAccess
  scope?: TerminalScope
  column: number
}): React.JSX.Element {
  const { setOpen, maximized, setMaximized } = terminal
  const close = useCallback(() => setOpen(false), [setOpen])
  const [started, setStarted] = useState(terminal.open)
  const [selectShell, setSelectShell] = useState(false)
  if (terminal.open && !started) setStarted(true)
  const start = (shell: boolean): void => {
    setSelectShell(shell)
    setStarted(true)
    setOpen(true)
  }
  return (
    <div
      className="min-h-0 overflow-hidden"
      data-window-region="terminal"
      style={{ gridColumn: column, gridRow: 2, display: terminal.open ? undefined : 'none' }}
    >
      {!started && <TerminalBootstrap scope={scope} onStart={start} />}
      {(started || terminal.open) && (
        <Suspense fallback={<div role="status">Loading terminal...</div>}>
          <TerminalPanel
            initialShellMenuOpen={selectShell}
            scope={scope}
            windowState={windowState}
            open={terminal.open}
            maximized={maximized}
            onClose={close}
            onOpen={() => setOpen(true)}
            onMaximize={() => setMaximized(!maximized)}
          />
        </Suspense>
      )}
    </div>
  )
}

function gridTemplate({ navigation, support, terminal }: WorkbenchPanels): React.CSSProperties {
  const terminalRows = terminal.maximized
    ? '0px minmax(0, 1fr)'
    : `minmax(0, 1fr) ${terminal.size}px`
  return {
    gridTemplateColumns: `${navigation.open ? `${navigation.size}px ` : ''}minmax(0, 1fr)${support.open ? ` ${support.size}px` : ''}`,
    gridTemplateRows: terminal.open ? terminalRows : 'minmax(0, 1fr)'
  }
}

export function WorkbenchLayout({
  children,
  navigation,
  context,
  supportingContextKey = context,
  hasContent,
  terminalScope,
  supportingSections = [],
  windowState,
  restored
}: WorkbenchLayoutProps): React.JSX.Element {
  const layout = useRef<HTMLDivElement>(null)
  const preferences = useWorkbenchPanels(!!terminalScope, windowState)
  const [bounds, setBounds] = useState({ width: window.innerWidth, height: window.innerHeight })
  useEffect(() => {
    const element = layout.current
    if (!element) return
    const observer = new ResizeObserver(() =>
      setBounds({ width: element.clientWidth, height: element.clientHeight })
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const savedPanels = fitPanels(preferences, bounds.width, bounds.height)
  const [preview, setPreview] = useState<{
    side: 'left' | 'right' | 'bottom'
    open: boolean
    size: number
  } | null>(null)
  const panels = preview
    ? {
        ...savedPanels,
        navigation:
          preview.side === 'left'
            ? { ...savedPanels.navigation, ...preview }
            : savedPanels.navigation,
        support:
          preview.side === 'right' ? { ...savedPanels.support, ...preview } : savedPanels.support,
        terminal:
          preview.side === 'bottom'
            ? { ...savedPanels.terminal, ...preview, maximized: false }
            : savedPanels.terminal
      }
    : savedPanels
  const { controls, tabs } = useSupportingTabs(supportingContextKey, supportingSections, () =>
    panels.support.setOpen(true)
  )
  const editorColumn = panels.navigation.open ? 2 : 1

  return (
    <SupportingPanelContext.Provider value={controls}>
      <div className="flex h-screen flex-col overflow-hidden surface-primary">
        <TitleBar context={context} panels={panels} />
        <div
          className="relative grid min-h-0 flex-1 gap-1 overflow-hidden p-1"
          ref={layout}
          style={{ ...gridTemplate(panels), visibility: restored ? undefined : 'hidden' }}
        >
          <div
            className="row-span-2 flex min-h-0 [&>aside]:w-full"
            data-window-region="navigation"
            style={{ display: panels.navigation.open ? undefined : 'none' }}
          >
            {navigation}
          </div>
          <section
            data-window-region="editor"
            className={`row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border ${hasContent ? 'border-foreground-secondary/20 surface-primary' : 'border-transparent'}`}
            style={{ gridColumn: editorColumn }}
          >
            {children}
          </section>
          <SupportingPanel column={editorColumn + 1} hidden={!panels.support.open}>
            <SupportingPanelVisible value={panels.support.open}>{tabs}</SupportingPanelVisible>
          </SupportingPanel>
          <TerminalRow
            terminal={panels.terminal}
            scope={terminalScope}
            column={editorColumn}
            windowState={windowState}
          />
          <PanelResizeHandles
            panels={panels}
            layout={layout}
            onPreview={(side, open, size) => setPreview({ side, open, size })}
            onCancel={() => setPreview(null)}
          />
        </div>
      </div>
    </SupportingPanelContext.Provider>
  )
}
