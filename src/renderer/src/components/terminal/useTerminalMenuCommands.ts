import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'
import type { TerminalInstance } from './TerminalInstance'
import type { Terminals } from './useTerminals'

interface TerminalMenuOptions {
  available: boolean
  open: boolean
  maximized: boolean
  onOpen: () => void
  onMaximize: () => void
  onSelectShell: () => void
}

/** The terminal that has the keyboard focus, or else the active one. */
export function focusedTerminal({ groups, active }: Terminals): TerminalInstance | undefined {
  // The focus can move before the state that makes its terminal the active one.
  const pane = document.activeElement?.closest<HTMLElement>('[data-terminal-id]')
  const panes = groups.flatMap((group) => group.panes)
  return panes.find(({ id }) => id === pane?.dataset.terminalId) ?? active
}

export function useTerminalMenuCommands(terminals: Terminals, options: TerminalMenuOptions): void {
  const { active } = terminals
  const usable = options.available && !!active
  // Terminals open one at a time.
  const canCreate = options.available && !terminals.busy && !!terminals.shells.length
  const inTerminal =
    (run: (instance: TerminalInstance) => unknown): (() => void) =>
    () => {
      const instance = focusedTerminal(terminals)
      if (!instance) return
      void run(instance)
      instance.terminal.focus()
    }
  useWorkbenchCommands([
    {
      id: 'terminal.copy',
      enabled: usable,
      run: inTerminal((instance) => instance.copy())
    },
    {
      id: 'terminal.paste',
      enabled: usable,
      run: inTerminal((instance) => instance.paste())
    },
    {
      id: 'terminal.selectAll',
      enabled: usable,
      run: inTerminal(({ terminal }) => terminal.selectAll())
    },
    {
      id: 'terminal.new',
      enabled: canCreate,
      run: () => {
        options.onOpen()
        void terminals.create()
      }
    },
    {
      id: 'terminal.split',
      enabled: canCreate && options.open && !!active,
      run: () => {
        void terminals.create(true)
      }
    },
    {
      id: 'terminal.close',
      enabled: usable,
      run: () => {
        const instance = focusedTerminal(terminals)
        if (instance) terminals.close(instance)
      }
    },
    {
      id: 'terminal.clear',
      enabled: usable,
      run: inTerminal((instance) => instance.clear())
    },
    {
      id: 'terminal.previous',
      enabled: options.available && terminals.projectGroups.length > 1,
      run: () => terminals.cycle(-1)
    },
    {
      id: 'terminal.next',
      enabled: options.available && terminals.projectGroups.length > 1,
      run: () => terminals.cycle(1)
    },
    {
      id: 'terminal.previousPane',
      enabled: options.available && (terminals.group?.panes.length ?? 0) > 1,
      run: () => terminals.cycle(-1, true)
    },
    {
      id: 'terminal.nextPane',
      enabled: options.available && (terminals.group?.panes.length ?? 0) > 1,
      run: () => terminals.cycle(1, true)
    },
    {
      id: 'terminal.shell',
      enabled: canCreate,
      run: () => {
        options.onOpen()
        options.onSelectShell()
      }
    },
    {
      id: 'terminal.maximize',
      label: options.maximized ? 'Restore Panel Size' : 'Maximize Panel',
      enabled: options.available && options.open,
      run: options.onMaximize
    }
  ])
}
