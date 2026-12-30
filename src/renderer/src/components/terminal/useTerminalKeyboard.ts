import type { TerminalScope } from '../../../../shared/terminal'
import { useWorkbenchCommands } from '../workbench/useWorkbenchCommands'
import { terminalScrollActions } from './terminalScrollActions'
import { focusedTerminal } from './useTerminalMenuCommands'
import type { Terminals } from './useTerminals'

export interface TerminalPanelProps {
  scope?: TerminalScope
  open: boolean
  maximized: boolean
  onClose: () => void
  onOpen: () => void
  onMaximize: () => void
}

/** Registers terminal scrollback and command-jump commands with the command registry. */
export function useTerminalKeyboard(terminals: Terminals, { scope }: TerminalPanelProps): void {
  const usable = !!scope && !!terminals.active
  useWorkbenchCommands(
    terminalScrollActions.map(({ id, run }) => ({
      id,
      enabled: usable,
      run: () => {
        const instance = focusedTerminal(terminals)
        if (!instance) return
        run(instance)
        instance.terminal.focus()
      }
    }))
  )
}
