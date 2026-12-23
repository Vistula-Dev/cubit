import type { TerminalInstance } from './TerminalInstance'

export interface TerminalScrollAction {
  label: string
  shortcut: string
  /** The key that runs it together with Shift. */
  code: string
  /** Whether Ctrl, or Command on macOS, is held as well. */
  command: boolean
  run: (instance: TerminalInstance) => void
}

export const terminalScrollActions: readonly TerminalScrollAction[] = [
  {
    label: 'Scroll up a page',
    shortcut: 'Shift+PageUp',
    code: 'PageUp',
    command: false,
    run: ({ terminal }) => terminal.scrollPages(-1)
  },
  {
    label: 'Scroll down a page',
    shortcut: 'Shift+PageDown',
    code: 'PageDown',
    command: false,
    run: ({ terminal }) => terminal.scrollPages(1)
  },
  {
    label: 'Scroll to top',
    shortcut: 'Ctrl+Shift+Home',
    code: 'Home',
    command: true,
    run: ({ terminal }) => terminal.scrollToTop()
  },
  {
    label: 'Scroll to bottom',
    shortcut: 'Ctrl+Shift+End',
    code: 'End',
    command: true,
    run: ({ terminal }) => terminal.scrollToBottom()
  },
  {
    label: 'Previous command (shell integration)',
    shortcut: 'Ctrl+Shift+Up',
    code: 'ArrowUp',
    command: true,
    run: (instance) => instance.jump(-1)
  },
  {
    label: 'Next command (shell integration)',
    shortcut: 'Ctrl+Shift+Down',
    code: 'ArrowDown',
    command: true,
    run: (instance) => instance.jump(1)
  }
]
