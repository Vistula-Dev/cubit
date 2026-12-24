import { useCallback, useRef, useState } from 'react'
import { TerminalPanel } from '../components/terminal/TerminalPanel'
import type { TerminalScope } from '../../../shared/terminal'
import {
  SupportingPanelContext,
  SupportingPanelVisible,
  type SupportingPanelSection
} from '../components/workbench/supportingPanelContext'
import { PanelResizeHandles } from './PanelResizeHandles'
import { TitleBar } from './TitleBar'
import { useSupportingTabs } from './useSupportingTabs'
import { useWorkbenchPanels, type WorkbenchPanels } from './useWorkbenchPanels'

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

function TerminalRow({
  terminal,
  scope,
  column
}: {
  terminal: WorkbenchPanels['terminal']
  scope?: TerminalScope
  column: number
}): React.JSX.Element {
  const { setOpen, maximized, setMaximized } = terminal
  const close = useCallback(() => setOpen(false), [setOpen])
  return (
    <div
      className="min-h-0 overflow-hidden"
      style={{ gridColumn: column, gridRow: 2, display: terminal.open ? undefined : 'none' }}
    >
      <TerminalPanel
        scope={scope}
        open={terminal.open}
        maximized={maximized}
        onClose={close}
        onOpen={() => setOpen(true)}
        onMaximize={() => setMaximized(!maximized)}
      />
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
  supportingSections = []
}: WorkbenchLayoutProps): React.JSX.Element {
  const layout = useRef<HTMLDivElement>(null)
  const savedPanels = useWorkbenchPanels(!!terminalScope)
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
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <TitleBar context={context} panels={panels} />
        <div
          className="relative grid min-h-0 flex-1 gap-1 overflow-hidden p-1"
          ref={layout}
          style={gridTemplate(panels)}
        >
          <div
            className="row-span-2 flex min-h-0 [&>aside]:w-full"
            style={{ display: panels.navigation.open ? undefined : 'none' }}
          >
            {navigation}
          </div>
          <section
            className={`row-start-1 flex min-h-0 flex-col overflow-hidden rounded-sm border ${hasContent ? 'border-foreground-secondary/20 bg-background' : 'border-transparent'}`}
            style={{ gridColumn: editorColumn }}
          >
            {children}
          </section>
          <SupportingPanel column={editorColumn + 1} hidden={!panels.support.open}>
            <SupportingPanelVisible value={panels.support.open}>{tabs}</SupportingPanelVisible>
          </SupportingPanel>
          <TerminalRow terminal={panels.terminal} scope={terminalScope} column={editorColumn} />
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
