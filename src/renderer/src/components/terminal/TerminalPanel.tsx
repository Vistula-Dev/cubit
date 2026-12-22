import { ActionIcon, Group, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core'
import {
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  ColumnsIcon,
  CaretDownIcon,
  DotsThreeIcon,
  PlusIcon,
  TrashIcon,
  TerminalWindowIcon,
  XIcon
} from '@phosphor-icons/react'
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import '@xterm/xterm/css/xterm.css'
import type { TerminalScope } from '../../../../shared/terminal'
import type { TerminalInstance } from '../../models/TerminalInstance'
import { useTerminals, type Terminals, type TerminalGroup } from './useTerminals'
import { useTerminalMenuCommands } from './useTerminalMenuCommands'
import {
  getCommandDefinition,
  type WorkbenchCommandId
} from '../../models/workbenchCommandDefinitions'

interface TerminalPanelProps {
  scope?: TerminalScope
  open: boolean
  maximized: boolean
  onClose: () => void
  onOpen: () => void
  onMaximize: () => void
}

function terminalControlLabel(label: string, id: WorkbenchCommandId): string {
  const shortcut = getCommandDefinition(id).shortcut
  return shortcut ? `${label} (${shortcut})` : label
}

function TerminalAction({
  label,
  icon,
  onClick,
  disabled = false
}: {
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        size="sm"
        className="!text-foreground hover:!bg-background-secondary disabled:!text-foreground-secondary"
        disabled={disabled}
        onClick={onClick}
        variant="subtle"
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}

function TerminalPane({
  instance,
  active,
  visible,
  onFocus
}: {
  instance: TerminalInstance
  active: boolean
  visible: boolean
  onFocus: () => void
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (host.current) instance.mount(host.current)
    return () => instance.unmount()
  }, [instance])
  useEffect(() => {
    if (visible) {
      instance.fit()
      if (active) instance.terminal.focus()
    }
  }, [instance, active, visible])
  return (
    <div
      aria-label={`${instance.shell.name} terminal`}
      data-terminal-id={instance.id}
      className="min-h-0 min-w-0 flex-1 overflow-hidden p-2"
      onFocusCapture={onFocus}
      ref={host}
    />
  )
}

function TerminalName({
  instance,
  focusable = false
}: {
  instance: TerminalInstance
  focusable?: boolean
}): React.JSX.Element {
  const integrated = useSyncExternalStore(
    instance.subscribeIntegration,
    instance.getIntegrationSnapshot
  )
  return (
    <Tooltip
      multiline
      label={
        <>
          <div>Starting directory: {instance.directory || 'Starting shell...'}</div>
          <div>Rich integration: {integrated ? 'Available' : 'Not detected'}</div>
        </>
      }
    >
      <span
        className="inline-flex min-w-0 max-w-full items-center gap-2"
        tabIndex={focusable ? 0 : undefined}
      >
        <TerminalWindowIcon aria-hidden size={15} className="shrink-0 text-foreground-secondary" />
        <Text component="span" size="xs" truncate className="!text-foreground">
          {instance.shell.name}
        </Text>
      </span>
    </Tooltip>
  )
}

function TerminalTargetActions({
  terminals,
  pane,
  navigation = false
}: {
  terminals: Terminals
  pane?: TerminalInstance
  navigation?: boolean
}): React.JSX.Element {
  return (
    <>
      <TerminalAction
        label={
          navigation ? 'Split terminal' : terminalControlLabel('Split terminal', 'terminal.split')
        }
        icon={<ColumnsIcon />}
        disabled={terminals.busy || !pane}
        onClick={() => void terminals.create(true, pane?.shell.id, pane)}
      />
      <TerminalAction
        label={
          navigation
            ? 'Close terminal'
            : terminalControlLabel('Close active terminal', 'terminal.close')
        }
        icon={<TrashIcon />}
        disabled={!pane}
        onClick={() => {
          if (pane) terminals.close(pane)
        }}
      />
    </>
  )
}

function TerminalNavigationEntry({
  terminals,
  group,
  pane
}: {
  terminals: Terminals
  group: TerminalGroup
  pane: TerminalInstance
}): React.JSX.Element {
  return (
    <div
      className={`group flex h-8 min-w-0 items-center rounded-sm px-2 hover:bg-foreground-secondary/20 ${pane.id === terminals.active?.id ? 'bg-foreground-secondary/20' : ''}`}
    >
      <UnstyledButton
        aria-pressed={pane.id === terminals.active?.id}
        className="!flex min-w-0 flex-1 items-center px-1 py-1 text-left !text-foreground"
        onClick={() => {
          terminals.select(group.id)
          terminals.focus(pane)
        }}
      >
        <TerminalName instance={pane} />
      </UnstyledButton>
      <span className="hidden shrink-0 items-center group-hover:flex group-focus-within:flex">
        <TerminalTargetActions terminals={terminals} pane={pane} navigation />
      </span>
    </div>
  )
}

function TerminalNavigationGroup({
  terminals,
  group
}: {
  terminals: Terminals
  group: TerminalGroup
}): React.JSX.Element {
  const split = group.panes.length > 1
  return (
    <div
      role={split ? 'group' : undefined}
      aria-label={split ? 'Split terminal group' : undefined}
      className={split ? 'relative my-1 pl-2' : undefined}
    >
      {split && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-2 left-0 w-1 border-y border-l border-foreground-secondary/60"
        />
      )}
      {group.panes.map((pane) => (
        <TerminalNavigationEntry key={pane.id} terminals={terminals} group={group} pane={pane} />
      ))}
    </div>
  )
}

function TerminalNavigation({ terminals }: { terminals: Terminals }): React.JSX.Element | null {
  if (terminals.projectGroups.reduce((count, group) => count + group.panes.length, 0) < 2)
    return null
  return (
    <nav
      aria-label="Terminal sessions"
      className="ml-2 w-36 max-w-[35%] shrink-0 overflow-y-auto border-l border-foreground-secondary/20 bg-background-secondary px-2 py-1"
    >
      {terminals.projectGroups.map((group) => (
        <TerminalNavigationGroup key={group.id} terminals={terminals} group={group} />
      ))}
    </nav>
  )
}

interface TerminalCommand {
  label: string
  shortcut: string
  run: () => void
}

function sharedTerminalCommand(id: WorkbenchCommandId, run: () => void): TerminalCommand {
  const { label, shortcut } = getCommandDefinition(id)
  return { label: label.charAt(0) + label.slice(1).toLowerCase(), shortcut: shortcut ?? '', run }
}

function terminalCommands(terminals: Terminals): TerminalCommand[] {
  const active = terminals.active
  return [
    sharedTerminalCommand('terminal.copy', () => {
      void active?.copy()
    }),
    sharedTerminalCommand('terminal.paste', () => {
      void active?.paste()
    }),
    sharedTerminalCommand('terminal.selectAll', () => active?.terminal.selectAll()),
    sharedTerminalCommand('terminal.clear', () => {
      void active?.clear()
    }),
    {
      label: 'Scroll up a page',
      shortcut: 'Shift+PageUp',
      run: () => active?.terminal.scrollPages(-1)
    },
    {
      label: 'Scroll down a page',
      shortcut: 'Shift+PageDown',
      run: () => active?.terminal.scrollPages(1)
    },
    {
      label: 'Scroll to top',
      shortcut: 'Ctrl+Shift+Home',
      run: () => active?.terminal.scrollToTop()
    },
    {
      label: 'Scroll to bottom',
      shortcut: 'Ctrl+Shift+End',
      run: () => active?.terminal.scrollToBottom()
    },
    {
      label: 'Previous command (shell integration)',
      shortcut: 'Ctrl+Shift+Up',
      run: () => active?.jump(-1)
    },
    {
      label: 'Next command (shell integration)',
      shortcut: 'Ctrl+Shift+Down',
      run: () => active?.jump(1)
    },
    sharedTerminalCommand('terminal.previous', () => terminals.cycle(-1)),
    sharedTerminalCommand('terminal.next', () => terminals.cycle(1)),
    sharedTerminalCommand('terminal.previousPane', () => terminals.cycle(-1, true)),
    sharedTerminalCommand('terminal.nextPane', () => terminals.cycle(1, true))
  ]
}

function TerminalCommands({ terminals }: { terminals: Terminals }): React.JSX.Element {
  const active = terminals.active
  const actions = terminalCommands(terminals)
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <ActionIcon
          size="sm"
          aria-label="Terminal commands and keyboard shortcuts"
          className="!text-foreground hover:!bg-background-secondary"
          variant="subtle"
        >
          <DotsThreeIcon size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary !bg-background !text-foreground">
        {actions.map((action) => (
          <Menu.Item
            key={action.label}
            className="!text-foreground hover:!bg-background-secondary"
            disabled={!active}
            onClick={() => {
              action.run()
              active?.terminal.focus()
            }}
            rightSection={
              <Text className="!text-foreground-secondary" size="xs">
                {action.shortcut}
              </Text>
            }
          >
            {action.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

interface ShellMenuControls {
  shellMenuOpen: boolean
  onShellMenuChange: (open: boolean) => void
}

function TerminalShellPicker({
  terminals,
  shellMenuOpen,
  onShellMenuChange
}: { terminals: Terminals } & ShellMenuControls): React.JSX.Element {
  return (
    <Menu position="bottom-end" opened={shellMenuOpen} onChange={onShellMenuChange}>
      <Menu.Target>
        <ActionIcon
          size="sm"
          aria-label="Select shell for new terminal"
          className="!text-foreground hover:!bg-background-secondary"
          disabled={terminals.busy || !terminals.shells.length}
          variant="subtle"
        >
          <CaretDownIcon size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background !border-foreground-secondary">
        {terminals.shells.map((shell) => (
          <Menu.Item
            key={shell.id}
            className="!text-foreground hover:!bg-background-secondary"
            onClick={() => {
              terminals.setShellId(shell.id)
              void terminals.create(false, shell.id)
            }}
          >
            {shell.name}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function TerminalSessionActions({
  terminals,
  ...shellMenu
}: { terminals: Terminals } & ShellMenuControls): React.JSX.Element {
  return (
    <>
      <Group
        aria-label="New terminal"
        role="group"
        gap={0}
        wrap="nowrap"
        className="rounded-sm hover:bg-background-secondary focus-within:bg-background-secondary [&_button]:!bg-transparent"
      >
        <TerminalAction
          label={terminalControlLabel('New terminal', 'terminal.new')}
          icon={<PlusIcon />}
          disabled={terminals.busy || !terminals.shellId}
          onClick={() => void terminals.create()}
        />
        <TerminalShellPicker terminals={terminals} {...shellMenu} />
      </Group>
      {terminals.projectGroups.reduce((count, group) => count + group.panes.length, 0) < 2 && (
        <TerminalTargetActions terminals={terminals} pane={terminals.active} />
      )}
    </>
  )
}

function TerminalPanelActions({
  maximized,
  onClose,
  onMaximize
}: Pick<TerminalPanelProps, 'maximized' | 'onClose' | 'onMaximize'>): React.JSX.Element {
  return (
    <>
      <TerminalAction
        label={terminalControlLabel(
          `${maximized ? 'Restore' : 'Maximize'} panel`,
          'terminal.maximize'
        )}
        icon={maximized ? <ArrowsInSimpleIcon /> : <ArrowsOutSimpleIcon />}
        onClick={onMaximize}
      />
      <TerminalAction
        label={terminalControlLabel('Hide terminal panel', 'view.terminal')}
        icon={<XIcon />}
        onClick={onClose}
      />
    </>
  )
}

function TerminalToolbar({
  terminals,
  maximized,
  onClose,
  onMaximize,
  ...shellMenu
}: ShellMenuControls &
  Pick<TerminalPanelProps, 'maximized' | 'onClose' | 'onMaximize'> & {
    terminals: Terminals
  }): React.JSX.Element {
  return (
    <Group
      gap={4}
      wrap="nowrap"
      className="min-w-0 shrink-0 border-b border-foreground-secondary/20 px-2 py-1"
    >
      <div className="min-w-8 flex-1">
        {terminals.active ? (
          <TerminalName instance={terminals.active} focusable />
        ) : (
          <TerminalWindowIcon aria-hidden size={15} className="text-foreground-secondary" />
        )}
      </div>
      <TerminalSessionActions terminals={terminals} {...shellMenu} />
      <TerminalCommands terminals={terminals} />
      <TerminalPanelActions maximized={maximized} onClose={onClose} onMaximize={onMaximize} />
    </Group>
  )
}

function useTerminalKeyboard(
  terminals: Terminals,
  props: TerminalPanelProps,
  root: React.RefObject<HTMLElement | null>
): void {
  const handleKey = useEffectEvent((event: KeyboardEvent): void => {
    if (!props.scope) return
    const inPanel = event.target instanceof Node && !!root.current?.contains(event.target)
    const paneId =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
        : undefined
    const active =
      terminals.groups.flatMap(({ panes }) => panes).find(({ id }) => id === paneId) ??
      terminals.active
    const control = event.ctrlKey || event.metaKey
    let action: (() => void) | undefined
    if (control && event.shiftKey && !event.altKey) {
      if (event.code === 'Backquote')
        action = () => {
          props.onOpen()
          void terminals.create()
        }
      else if (event.code === 'Digit5' && props.open) action = () => void terminals.create(true)
      else if (event.code === 'KeyJ' && props.open) action = props.onMaximize
      else if (inPanel) {
        if (event.code === 'KeyW')
          action = () => {
            if (active) terminals.close(active)
          }
        else if (event.code === 'KeyC')
          action = () => {
            void active?.copy()
          }
        else if (event.code === 'KeyV')
          action = () => {
            void active?.paste()
          }
        else if (event.code === 'KeyA') action = () => active?.terminal.selectAll()
        else if (event.code === 'KeyK')
          action = () => {
            void active?.clear()
          }
        else if (event.code === 'BracketLeft') action = () => terminals.cycle(-1, true)
        else if (event.code === 'BracketRight') action = () => terminals.cycle(1, true)
        else if (event.code === 'Home') action = () => active?.terminal.scrollToTop()
        else if (event.code === 'End') action = () => active?.terminal.scrollToBottom()
        else if (event.code === 'ArrowUp') action = () => active?.jump(-1)
        else if (event.code === 'ArrowDown') action = () => active?.jump(1)
      }
    } else if (
      props.open &&
      control &&
      !event.shiftKey &&
      !event.altKey &&
      (event.code === 'KeyJ' || event.code === 'Backquote')
    ) {
      action = props.onClose
    } else if (inPanel && (event.code === 'PageUp' || event.code === 'PageDown')) {
      const step = event.code === 'PageUp' ? -1 : 1
      if (control && !event.shiftKey && !event.altKey) action = () => terminals.cycle(step)
      else if (event.shiftKey && !control && !event.altKey)
        action = () => active?.terminal.scrollPages(step)
    }
    if (!action) return
    event.preventDefault()
    event.stopImmediatePropagation()
    action()
  })
  useEffect(() => {
    const handle = (event: KeyboardEvent): void => handleKey(event)
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [])
}

function TerminalGroups({
  terminals,
  open,
  scope
}: { terminals: Terminals } & Pick<TerminalPanelProps, 'open' | 'scope'>): React.JSX.Element {
  return (
    <>
      {terminals.groups.map((group) => {
        const visible =
          open &&
          group.id === terminals.group?.id &&
          group.panes[0]?.scope.projectId === scope?.projectId
        return (
          <div
            key={group.id}
            className="min-h-0 flex-1 divide-x divide-foreground-secondary/20"
            style={{ display: visible ? 'flex' : 'none' }}
          >
            {group.panes.map((instance) => (
              <TerminalPane
                key={instance.id}
                instance={instance}
                active={instance.id === group.activeId}
                visible={visible}
                onFocus={() => {
                  if (instance.id !== group.activeId) terminals.focus(instance)
                }}
              />
            ))}
          </div>
        )
      })}
    </>
  )
}

export function TerminalPanel(props: TerminalPanelProps): React.JSX.Element {
  const terminals = useTerminals(props.scope, props.open, props.onClose)
  const root = useRef<HTMLElement>(null)
  const [shellMenuOpen, setShellMenuOpen] = useState(false)
  useTerminalMenuCommands(terminals, {
    ...props,
    available: !!props.scope,
    onSelectShell: () => setShellMenuOpen(true)
  })
  useTerminalKeyboard(terminals, props, root)
  return (
    <section
      aria-label="Terminal panel"
      data-terminal-panel
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background text-foreground"
      ref={root}
    >
      <TerminalToolbar
        shellMenuOpen={shellMenuOpen}
        onShellMenuChange={setShellMenuOpen}
        terminals={terminals}
        maximized={props.maximized}
        onClose={props.onClose}
        onMaximize={props.onMaximize}
      />
      {terminals.error && (
        <Text role="alert" size="sm" className="!text-foreground" px="sm">
          {terminals.error}
        </Text>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <TerminalGroups terminals={terminals} open={props.open} scope={props.scope} />
        </div>
        <TerminalNavigation terminals={terminals} />
      </div>
    </section>
  )
}
