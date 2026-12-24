import { isMac } from '../../utils/platform'
import type { WorkbenchCommandId } from '../workbench/workbenchCommandDefinitions'

function isPanelToggle({ code, ctrlKey, metaKey }: KeyboardEvent): boolean {
  if (code === 'Backquote') return ctrlKey && !metaKey
  return code === 'KeyJ' && (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey)
}

/** What a key does anywhere in the window, even before the terminal panel has loaded. */
export function globalTerminalCommand(event: KeyboardEvent): WorkbenchCommandId | undefined {
  if (!event.shiftKey) return isPanelToggle(event) ? 'view.terminal' : undefined
  return event.code === 'Backquote' && (event.ctrlKey || event.metaKey) ? 'terminal.new' : undefined
}
