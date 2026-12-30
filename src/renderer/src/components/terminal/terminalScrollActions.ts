import type { WorkbenchCommandId } from '../workbench/workbenchCommandDefinitions'
import type { TerminalInstance } from './TerminalInstance'

export interface TerminalScrollAction {
  id: WorkbenchCommandId
  run: (instance: TerminalInstance) => void
}

export const terminalScrollActions: readonly TerminalScrollAction[] = [
  {
    id: 'terminal.scrollPageUp',
    run: ({ terminal }) => terminal.scrollPages(-1)
  },
  {
    id: 'terminal.scrollPageDown',
    run: ({ terminal }) => terminal.scrollPages(1)
  },
  {
    id: 'terminal.scrollToTop',
    run: ({ terminal }) => terminal.scrollToTop()
  },
  {
    id: 'terminal.scrollToBottom',
    run: ({ terminal }) => terminal.scrollToBottom()
  },
  {
    id: 'terminal.previousCommand',
    run: (instance) => instance.jump(-1)
  },
  {
    id: 'terminal.nextCommand',
    run: (instance) => instance.jump(1)
  }
]
