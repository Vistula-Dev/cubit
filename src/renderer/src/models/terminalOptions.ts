import type { MantineColorScheme } from '@mantine/core'
import type { ITerminalOptions } from '@xterm/xterm'
import type { AppSettings } from '../../../shared/settings'

export function terminalOptions(
  settings: Pick<
    AppSettings,
    'terminal.fontFamily' | 'terminal.fontSize' | 'terminal.cursorBlink' | 'terminal.scrollback'
  >,
  scheme: MantineColorScheme
): ITerminalOptions {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string): string => style.getPropertyValue(`--color-${name}`).trim()
  const palette = {
    black: color('background'),
    red: color('danger'),
    green: color('kanban-done'),
    yellow: color('kanban-planning'),
    blue: color('kanban-running'),
    magenta: color('kanban-review'),
    cyan: color('proposal-1'),
    white: color('foreground')
  }
  return {
    fontFamily: settings['terminal.fontFamily'],
    fontSize: settings['terminal.fontSize'],
    cursorBlink: settings['terminal.cursorBlink'],
    scrollback: settings['terminal.scrollback'],
    theme: {
      ...palette,
      brightBlack: color('foreground-secondary'),
      brightRed: palette.red,
      brightGreen: palette.green,
      brightYellow: palette.yellow,
      brightBlue: palette.blue,
      brightMagenta: palette.magenta,
      brightCyan: palette.cyan,
      brightWhite: palette.white,
      background: palette.black,
      foreground: palette.white,
      cursor: palette.white,
      selectionBackground:
        scheme === 'light' ? color('kanban-running') + '40' : color('background-secondary')
    }
  }
}
