import { FloatingWindowActions } from './FloatingWindowActions'
import { isFloatingWindow } from '../components/workbench/useWorkbenchSession'
import { Group } from '@mantine/core'
import { SidebarSimpleIcon, SquaresFourIcon, TerminalWindowIcon } from '@phosphor-icons/react'
import type { ComponentProps } from 'react'
import { IconButton } from '../components/IconButton'
import { useCommandLabel } from '../components/workbench/useWorkbenchCommands'
import { isMac } from '../utils/platform'
import { TopMenus } from './TopMenus'
import type { WorkbenchPanels } from './useWorkbenchPanels'

function PanelToggle({
  active,
  ...props
}: Pick<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'onClick' | 'disabled'> & {
  active: boolean
}): React.JSX.Element {
  return (
    <IconButton
      {...props}
      aria-pressed={active}
      className={
        active
          ? '!bg-background !text-foreground'
          : '!text-foreground-secondary hover:!bg-background'
      }
    />
  )
}

function TitleBarControls({ navigation, support, terminal }: WorkbenchPanels): React.JSX.Element {
  const navigationLabel = useCommandLabel(
    `${navigation.open ? 'Hide' : 'Show'} left side bar`,
    'view.navigation'
  )
  const supportLabel = useCommandLabel(
    `${support.open ? 'Hide' : 'Show'} right side bar`,
    'view.support'
  )
  const terminalLabel = useCommandLabel(
    `${terminal.open ? 'Hide' : 'Show'} terminal panel`,
    'view.terminal'
  )
  return (
    <Group className="[app-region:no-drag]" gap={2}>
      <PanelToggle
        active={navigation.open}
        icon={<SidebarSimpleIcon aria-hidden size={18} />}
        label={navigationLabel}
        onClick={navigation.toggle}
      />
      <PanelToggle
        active={support.open}
        icon={<SidebarSimpleIcon aria-hidden className="rotate-180" size={18} />}
        label={supportLabel}
        onClick={support.toggle}
      />
      <PanelToggle
        active={terminal.open}
        disabled={!terminal.available}
        icon={<TerminalWindowIcon aria-hidden size={18} />}
        label={terminalLabel}
        onClick={terminal.toggle}
      />
    </Group>
  )
}

export function TitleBar({
  context,
  panels
}: {
  context: string
  panels: WorkbenchPanels
}): React.JSX.Element {
  const floating = isFloatingWindow()
  return (
    <header
      aria-label="Window title bar"
      className="relative flex h-9 shrink-0 items-center border-b border-foreground-secondary/20 bg-background-secondary px-2 select-none [app-region:drag]"
      style={{ paddingLeft: isMac ? 80 : 8, paddingRight: isMac ? 8 : 140 }}
    >
      <div
        className={`flex ${floating ? 'shrink-0 mr-auto' : 'min-w-0 flex-1'} items-center gap-3 overflow-hidden text-foreground-secondary`}
      >
        <SquaresFourIcon aria-hidden className="shrink-0 text-foreground" size={18} />
        <TopMenus />
      </div>
      <div
        aria-label={`Workspace: ${context}`}
        className={`${floating ? 'mr-2 min-w-0' : 'absolute left-1/2 -translate-x-1/2'} w-64 max-w-[30vw] truncate rounded-sm border border-foreground-secondary/20 bg-background px-3 py-0.5 text-center text-xs text-foreground-secondary hover:text-foreground [app-region:no-drag]`}
      >
        Cubit · {context}
      </div>
      {floating && <FloatingWindowActions />}
      <TitleBarControls {...panels} />
    </header>
  )
}
