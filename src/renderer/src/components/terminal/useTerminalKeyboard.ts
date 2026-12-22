import { useEffect, useEffectEvent } from 'react'
import { isMac } from '../../utils/platform'
import type { TerminalScope } from '../../../../shared/terminal'
import { workbenchCommands } from '../workbench/WorkbenchCommands'
import type { WorkbenchCommandId } from '../workbench/workbenchCommandDefinitions'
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

type CommandKeys = Record<string, WorkbenchCommandId | undefined>

/** What Ctrl+Shift and a key do anywhere in the window while the panel is open. */
const openPanelKeys: CommandKeys = { Digit5: 'terminal.split', KeyJ: 'terminal.maximize' }

/** What Ctrl+Shift and a key do while the panel has the focus. */
const focusedPanelKeys: CommandKeys = {
  KeyW: 'terminal.close',
  KeyC: 'terminal.copy',
  KeyV: 'terminal.paste',
  KeyA: 'terminal.selectAll',
  KeyK: 'terminal.clear',
  BracketLeft: 'terminal.previousPane',
  BracketRight: 'terminal.nextPane'
}

function isPanelToggle({ code, ctrlKey, metaKey }: KeyboardEvent): boolean {
  if (code === 'Backquote') return ctrlKey && !metaKey
  return code === 'KeyJ' && (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey)
}

function shortcutCommand(
  event: KeyboardEvent,
  open: boolean,
  inPanel: boolean
): WorkbenchCommandId | undefined {
  const { code, shiftKey } = event
  if (!shiftKey && isPanelToggle(event)) return 'view.terminal'
  if (!event.ctrlKey && !event.metaKey) return undefined
  if (shiftKey) {
    if (code === 'Backquote') return 'terminal.new'
    return (
      (open ? openPanelKeys[code] : undefined) ?? (inPanel ? focusedPanelKeys[code] : undefined)
    )
  }
  if (!inPanel) return undefined
  if (code === 'PageUp') return 'terminal.previous'
  return code === 'PageDown' ? 'terminal.next' : undefined
}

function scrollAction(event: KeyboardEvent): (typeof terminalScrollActions)[number] | undefined {
  const command = event.ctrlKey || event.metaKey
  if (!event.shiftKey) return undefined
  return terminalScrollActions.find(
    (action) => action.code === event.code && action.command === command
  )
}

/** Keyboard control of the terminal panel, ahead of the shell that would receive the keys. */
export function useTerminalKeyboard(
  terminals: Terminals,
  { scope, open }: TerminalPanelProps,
  root: React.RefObject<HTMLElement | null>
): void {
  const handleKey = useEffectEvent((event: KeyboardEvent): void => {
    if (!scope || event.altKey) return
    const inPanel = event.target instanceof Node && !!root.current?.contains(event.target)
    const command = shortcutCommand(event, open, inPanel)
    const scroll = inPanel ? scrollAction(event) : undefined
    if (!command && !scroll) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // Holding the keys down must not open and close the panel in turn.
    if (command && !(event.repeat && command === 'view.terminal'))
      workbenchCommands.execute(command)
    const instance = focusedTerminal(terminals)
    if (instance) scroll?.run(instance)
  })
  useEffect(() => {
    const handle = (event: KeyboardEvent): void => handleKey(event)
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  }, [])
}
