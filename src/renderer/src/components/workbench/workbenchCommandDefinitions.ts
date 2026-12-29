export const menuNames = ['File', 'Edit', 'View', 'Go', 'Run', 'Terminal', 'Window'] as const
export type WorkbenchMenuName = (typeof menuNames)[number]

interface CommandDefinition {
  id: string
  label: string
  menu: WorkbenchMenuName
  shortcut?: string
  macShortcut?: string
  section?: string
}

/** Label for the Stop Turn shortcut (VS Code `workbench.action.chat.cancel` defaults). */
export function stopShortcutLabel(mac: boolean): string {
  const definition = getCommandDefinition('run.stop')
  return mac ? (definition.macShortcut ?? definition.shortcut ?? '') : (definition.shortcut ?? '')
}

/** Whether a keyboard event matches the platform Stop Turn shortcut with exact modifiers. */
export function isStopShortcut(
  event: Pick<
    KeyboardEvent,
    'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'isComposing'
  >,
  mac: boolean
): boolean {
  if (event.repeat || event.isComposing || event.shiftKey || event.metaKey) return false
  if (mac) return event.ctrlKey && !event.altKey && event.key === 'Escape'
  return event.altKey && !event.ctrlKey && event.key === 'Backspace'
}

export const commandDefinitions = [
  {
    id: 'terminal.copy',
    label: 'Copy Selection',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+C',
    section: 'Editing'
  },
  {
    id: 'terminal.paste',
    label: 'Paste',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+V',
    section: 'Editing'
  },
  {
    id: 'terminal.selectAll',
    label: 'Select All',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+A',
    section: 'Editing'
  },
  { id: 'file.newProject', label: 'New Project…', menu: 'File' },
  { id: 'file.newIdea', label: 'New Idea…', menu: 'File' },
  { id: 'file.newConversation', label: 'New Conversation', menu: 'File' },
  { id: 'file.newWorkItem', label: 'New Work Item…', menu: 'File' },
  { id: 'file.close', label: 'Close Tab', menu: 'File', shortcut: 'Ctrl+W', section: 'Tabs' },
  { id: 'file.closeOthers', label: 'Close Other Tabs', menu: 'File', section: 'Tabs' },
  { id: 'file.closeAll', label: 'Close All Tabs', menu: 'File', section: 'Tabs' },
  {
    id: 'file.reopen',
    label: 'Reopen Closed Tab',
    menu: 'File',
    shortcut: 'Ctrl+Shift+T',
    section: 'Tabs'
  },
  {
    id: 'file.settings',
    label: 'Settings…',
    menu: 'File',
    shortcut: 'Ctrl+,',
    section: 'Preferences'
  },
  { id: 'edit.undo', label: 'Undo', menu: 'Edit', shortcut: 'Ctrl+Z' },
  { id: 'edit.redo', label: 'Redo', menu: 'Edit', shortcut: 'Ctrl+Shift+Z' },
  { id: 'edit.cut', label: 'Cut', menu: 'Edit', shortcut: 'Ctrl+X', section: 'Clipboard' },
  { id: 'edit.copy', label: 'Copy', menu: 'Edit', shortcut: 'Ctrl+C', section: 'Clipboard' },
  { id: 'edit.paste', label: 'Paste', menu: 'Edit', shortcut: 'Ctrl+V', section: 'Clipboard' },
  {
    id: 'edit.selectAll',
    label: 'Select All',
    menu: 'Edit',
    shortcut: 'Ctrl+A',
    section: 'Clipboard'
  },
  { id: 'view.navigation', label: 'Left Sidebar', menu: 'View', shortcut: 'Ctrl+B' },
  { id: 'view.support', label: 'Right Sidebar', menu: 'View', shortcut: 'Ctrl+Alt+B' },
  { id: 'view.terminal', label: 'Terminal Panel', menu: 'View', shortcut: 'Ctrl+`' },
  {
    id: 'view.split',
    label: 'Split Editor Right',
    menu: 'View',
    shortcut: 'Ctrl+\\',
    section: 'Editor'
  },
  { id: 'view.splitInside', label: 'Split Editor in Group', menu: 'View', section: 'Editor' },
  { id: 'view.maximize', label: 'Maximize Group', menu: 'View', section: 'Editor' },
  { id: 'view.single', label: 'Single Group', menu: 'View', section: 'Editor Layout' },
  { id: 'view.columns', label: 'Two Columns', menu: 'View', section: 'Editor Layout' },
  { id: 'view.rows', label: 'Two Rows', menu: 'View', section: 'Editor Layout' },
  { id: 'view.threeColumns', label: 'Three Columns', menu: 'View', section: 'Editor Layout' },
  { id: 'view.grid', label: 'Grid (2 × 2)', menu: 'View', section: 'Editor Layout' },
  { id: 'view.appearance', label: 'Appearance Settings…', menu: 'View', section: 'Preferences' },
  { id: 'go.search', label: 'Search…', menu: 'Go', shortcut: 'Ctrl+P' },
  { id: 'go.ideas', label: 'Ideas', menu: 'Go' },
  { id: 'go.inbox', label: 'Inbox', menu: 'Go', shortcut: 'Ctrl+Shift+Y' },
  { id: 'go.project', label: 'Current Project', menu: 'Go' },
  {
    id: 'go.previousTab',
    label: 'Previous Tab',
    menu: 'Go',
    shortcut: 'Ctrl+Shift+Tab',
    section: 'Editors'
  },
  { id: 'go.nextTab', label: 'Next Tab', menu: 'Go', shortcut: 'Ctrl+Tab', section: 'Editors' },
  {
    id: 'go.previousGroup',
    label: 'Focus Group Left',
    menu: 'Go',
    shortcut: 'Ctrl+Alt+Left',
    section: 'Editors'
  },
  {
    id: 'go.nextGroup',
    label: 'Focus Group Right',
    menu: 'Go',
    shortcut: 'Ctrl+Alt+Right',
    section: 'Editors'
  },
  {
    id: 'run.stop',
    label: 'Stop',
    menu: 'Run',
    shortcut: 'Alt+Backspace',
    macShortcut: 'Ctrl+Esc'
  },
  { id: 'run.retry', label: 'Retry', menu: 'Run' },
  { id: 'run.accept', label: 'Accept Implementation…', menu: 'Run' },
  { id: 'terminal.new', label: 'New Terminal', menu: 'Terminal', shortcut: 'Ctrl+Shift+`' },
  { id: 'terminal.split', label: 'Split Terminal', menu: 'Terminal', shortcut: 'Ctrl+Shift+5' },
  {
    id: 'terminal.close',
    label: 'Close Active Terminal',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+W'
  },
  { id: 'terminal.clear', label: 'Clear Terminal', menu: 'Terminal', shortcut: 'Ctrl+Shift+K' },
  {
    id: 'terminal.previous',
    label: 'Previous Terminal',
    menu: 'Terminal',
    shortcut: 'Ctrl+PageUp',
    section: 'Navigation'
  },
  {
    id: 'terminal.next',
    label: 'Next Terminal',
    menu: 'Terminal',
    shortcut: 'Ctrl+PageDown',
    section: 'Navigation'
  },
  {
    id: 'terminal.previousPane',
    label: 'Previous Split Pane',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+[',
    section: 'Navigation'
  },
  {
    id: 'terminal.nextPane',
    label: 'Next Split Pane',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+]',
    section: 'Navigation'
  },
  { id: 'terminal.shell', label: 'Select Shell…', menu: 'Terminal', section: 'Panel' },
  {
    id: 'terminal.maximize',
    label: 'Maximize Panel',
    menu: 'Terminal',
    shortcut: 'Ctrl+Shift+J',
    section: 'Panel'
  }
] as const satisfies readonly CommandDefinition[]

export type WorkbenchCommandId = (typeof commandDefinitions)[number]['id']
export type WorkbenchCommandDefinition = CommandDefinition & { id: WorkbenchCommandId }

export interface WorkbenchCommand {
  id: WorkbenchCommandId
  run: () => void
  enabled?: boolean
  checked?: boolean
  label?: string
  shortcut?: string
}

export type WorkbenchCommandState = Omit<WorkbenchCommand, 'run' | 'enabled'> & { enabled: boolean }

export function getCommandDefinition(id: WorkbenchCommandId): WorkbenchCommandDefinition {
  const definitions: readonly WorkbenchCommandDefinition[] = commandDefinitions
  const definition = definitions.find((entry) => entry.id === id)
  if (!definition) throw new Error(`Unknown workbench command: ${id}`)
  return definition
}

export function formatCommandShortcut(shortcut: string, mac: boolean): string {
  return mac ? shortcut.replace('Ctrl', '⌘').replace('Alt', '⌥') : shortcut
}
