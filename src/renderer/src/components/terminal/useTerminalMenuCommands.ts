import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'
import type { Terminals } from './useTerminals'

interface TerminalMenuOptions {
  available: boolean
  open: boolean
  maximized: boolean
  onOpen: () => void
  onMaximize: () => void
  onSelectShell: () => void
}

export function useTerminalMenuCommands(terminals: Terminals, options: TerminalMenuOptions): void {
  const { active } = terminals
  const ready = options.available && !terminals.busy
  const focusAfter =
    (run: () => void): (() => void) =>
    () => {
      run()
      active?.terminal.focus()
    }
  useWorkbenchCommands([
    {
      id: 'terminal.copy',
      enabled: ready && !!active,
      run: focusAfter(() => {
        void active?.copy()
      })
    },
    {
      id: 'terminal.paste',
      enabled: ready && !!active,
      run: focusAfter(() => {
        void active?.paste()
      })
    },
    {
      id: 'terminal.selectAll',
      enabled: ready && !!active,
      run: focusAfter(() => active?.terminal.selectAll())
    },
    {
      id: 'terminal.new',
      enabled: ready && !!terminals.shells.length,
      run: () => {
        options.onOpen()
        void terminals.create()
      }
    },
    {
      id: 'terminal.split',
      enabled: ready && options.open && !!active,
      run: () => {
        void terminals.create(true)
      }
    },
    {
      id: 'terminal.close',
      enabled: ready && !!active,
      run: () => {
        if (active) terminals.close(active)
      }
    },
    {
      id: 'terminal.clear',
      enabled: ready && !!active,
      run: focusAfter(() => {
        void active?.clear()
      })
    },
    {
      id: 'terminal.previous',
      enabled: ready && terminals.projectGroups.length > 1,
      run: () => terminals.cycle(-1)
    },
    {
      id: 'terminal.next',
      enabled: ready && terminals.projectGroups.length > 1,
      run: () => terminals.cycle(1)
    },
    {
      id: 'terminal.previousPane',
      enabled: ready && (terminals.group?.panes.length ?? 0) > 1,
      run: () => terminals.cycle(-1, true)
    },
    {
      id: 'terminal.nextPane',
      enabled: ready && (terminals.group?.panes.length ?? 0) > 1,
      run: () => terminals.cycle(1, true)
    },
    {
      id: 'terminal.shell',
      enabled: ready && !!terminals.shells.length,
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
