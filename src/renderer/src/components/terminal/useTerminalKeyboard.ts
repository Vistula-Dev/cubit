import { useEffect, useEffectEvent } from 'react'
import { isMac } from '../../utils/platform'
import type { TerminalScope } from '../../../../shared/terminal'
import type { TerminalInstance } from './TerminalInstance'
import type { Terminals } from './useTerminals'

export interface TerminalPanelProps {
  scope?: TerminalScope
  open: boolean
  maximized: boolean
  onClose: () => void
  onOpen: () => void
  onMaximize: () => void
}

interface Shortcut {
  event: KeyboardEvent
  terminals: Terminals
  panel: TerminalPanelProps
  /** Ctrl, or Command on macOS. */
  command: boolean
  inPanel: boolean
  /** The terminal that has the focus, or else the active one. */
  active: TerminalInstance | undefined
}

/** What Ctrl+Shift and a key do while the panel has the focus. */
const panelKeys: Record<
  string,
  ((terminals: Terminals, active: TerminalInstance | undefined) => unknown) | undefined
> = {
  KeyW: (terminals, active) => active && terminals.close(active),
  KeyC: (_terminals, active) => active?.copy(),
  KeyV: (_terminals, active) => active?.paste(),
  KeyA: (_terminals, active) => active?.terminal.selectAll(),
  KeyK: (_terminals, active) => active?.clear(),
  BracketLeft: (terminals) => terminals.cycle(-1, true),
  BracketRight: (terminals) => terminals.cycle(1, true),
  Home: (_terminals, active) => active?.terminal.scrollToTop(),
  End: (_terminals, active) => active?.terminal.scrollToBottom(),
  ArrowUp: (_terminals, active) => active?.jump(-1),
  ArrowDown: (_terminals, active) => active?.jump(1)
}

function isPanelToggle({ code, ctrlKey, metaKey }: KeyboardEvent): boolean {
  if (code === 'Backquote') return ctrlKey && !metaKey
  return code === 'KeyJ' && (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey)
}

function shiftedAction({
  event,
  terminals,
  panel,
  inPanel,
  active
}: Shortcut): (() => unknown) | undefined {
  if (event.code === 'Backquote')
    return () => {
      panel.onOpen()
      void terminals.create()
    }
  if (panel.open && event.code === 'Digit5') return () => terminals.create(true)
  if (panel.open && event.code === 'KeyJ') return panel.onMaximize
  const action = inPanel ? panelKeys[event.code] : undefined
  return action && (() => action(terminals, active))
}

function shortcutAction(shortcut: Shortcut): (() => unknown) | undefined {
  const { event, terminals, panel, command, inPanel, active } = shortcut
  if (event.altKey) return undefined
  if (command && event.shiftKey) return shiftedAction(shortcut)
  if (!event.shiftKey && isPanelToggle(event)) return panel.open ? panel.onClose : panel.onOpen
  if (!inPanel || (event.code !== 'PageUp' && event.code !== 'PageDown')) return undefined
  const step = event.code === 'PageUp' ? -1 : 1
  if (command) return () => terminals.cycle(step)
  return event.shiftKey ? () => active?.terminal.scrollPages(step) : undefined
}

/** Keyboard control of the terminal panel, ahead of the shell that would receive the keys. */
export function useTerminalKeyboard(
  terminals: Terminals,
  panel: TerminalPanelProps,
  root: React.RefObject<HTMLElement | null>
): void {
  const handleKey = useEffectEvent((event: KeyboardEvent): void => {
    if (!panel.scope) return
    const paneId =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
        : undefined
    const panes = terminals.groups.flatMap((group) => group.panes)
    const action = shortcutAction({
      event,
      terminals,
      panel,
      command: event.ctrlKey || event.metaKey,
      inPanel: event.target instanceof Node && !!root.current?.contains(event.target),
      active: panes.find(({ id }) => id === paneId) ?? terminals.active
    })
    if (!action) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // Holding the keys down must not open and close the panel in turn.
    if (!(event.repeat && isPanelToggle(event))) action()
  })
  useEffect(() => {
    const handle = (event: KeyboardEvent): void => handleKey(event)
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [])
}
