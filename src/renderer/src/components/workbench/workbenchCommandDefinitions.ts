export const menuNames = ['File', 'Edit', 'View', 'Go', 'Run', 'Terminal', 'Window'] as const
export type WorkbenchMenuName = (typeof menuNames)[number]

export const commandCategories = menuNames
export type WorkbenchCommandCategory = WorkbenchMenuName

interface CommandDefinition {
  id: string
  label: string
  category: WorkbenchCommandCategory
  menu?: WorkbenchMenuName
  section?: string
  /** Whether holding the bound key may invoke this command repeatedly. */
  repeatable?: boolean
}

export const commandDefinitions = [
  {
    id: 'terminal.copy',
    label: 'Copy Selection',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Editing'
  },
  {
    id: 'terminal.paste',
    label: 'Paste',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Editing'
  },
  {
    id: 'terminal.selectAll',
    label: 'Select All',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Editing'
  },
  { id: 'file.newProject', label: 'New Project…', category: 'File', menu: 'File' },
  { id: 'file.newIdea', label: 'New Idea…', category: 'File', menu: 'File' },
  { id: 'file.newConversation', label: 'New Conversation', category: 'File', menu: 'File' },
  { id: 'file.newWorkItem', label: 'New Work Item…', category: 'File', menu: 'File' },
  { id: 'file.close', label: 'Close Tab', category: 'File', menu: 'File', section: 'Tabs' },
  {
    id: 'file.closeOthers',
    label: 'Close Other Tabs',
    category: 'File',
    menu: 'File',
    section: 'Tabs'
  },
  {
    id: 'file.closeAll',
    label: 'Close All Tabs',
    category: 'File',
    menu: 'File',
    section: 'Tabs'
  },
  {
    id: 'file.closeGroup',
    label: 'Close Unpinned Tabs in Group',
    category: 'File'
  },
  {
    id: 'file.reopen',
    label: 'Reopen Closed Tab',
    category: 'File',
    menu: 'File',
    section: 'Tabs'
  },
  {
    id: 'file.settings',
    label: 'Settings…',
    category: 'File',
    menu: 'File',
    section: 'Preferences'
  },
  { id: 'edit.undo', label: 'Undo', category: 'Edit', menu: 'Edit' },
  { id: 'edit.redo', label: 'Redo', category: 'Edit', menu: 'Edit' },
  { id: 'edit.cut', label: 'Cut', category: 'Edit', menu: 'Edit', section: 'Clipboard' },
  { id: 'edit.copy', label: 'Copy', category: 'Edit', menu: 'Edit', section: 'Clipboard' },
  { id: 'edit.paste', label: 'Paste', category: 'Edit', menu: 'Edit', section: 'Clipboard' },
  {
    id: 'edit.selectAll',
    label: 'Select All',
    category: 'Edit',
    menu: 'Edit',
    section: 'Clipboard'
  },
  { id: 'view.navigation', label: 'Left Sidebar', category: 'View', menu: 'View' },
  { id: 'view.support', label: 'Right Sidebar', category: 'View', menu: 'View' },
  { id: 'view.terminal', label: 'Terminal Panel', category: 'View', menu: 'View' },
  {
    id: 'view.split',
    label: 'Split Editor Right',
    category: 'View',
    menu: 'View',
    section: 'Editor'
  },
  {
    id: 'view.splitInside',
    label: 'Split Editor in Group',
    category: 'View',
    menu: 'View',
    section: 'Editor'
  },
  {
    id: 'view.maximize',
    label: 'Maximize Group',
    category: 'View',
    menu: 'View',
    section: 'Editor'
  },
  {
    id: 'view.single',
    label: 'Single Group',
    category: 'View',
    menu: 'View',
    section: 'Editor Layout'
  },
  {
    id: 'view.columns',
    label: 'Two Columns',
    category: 'View',
    menu: 'View',
    section: 'Editor Layout'
  },
  {
    id: 'view.rows',
    label: 'Two Rows',
    category: 'View',
    menu: 'View',
    section: 'Editor Layout'
  },
  {
    id: 'view.threeColumns',
    label: 'Three Columns',
    category: 'View',
    menu: 'View',
    section: 'Editor Layout'
  },
  {
    id: 'view.grid',
    label: 'Grid (2 × 2)',
    category: 'View',
    menu: 'View',
    section: 'Editor Layout'
  },
  {
    id: 'view.appearance',
    label: 'Appearance Settings…',
    category: 'View',
    menu: 'View',
    section: 'Preferences'
  },
  { id: 'view.moveTabLeft', label: 'Move Tab Left', category: 'View', repeatable: true },
  { id: 'view.moveTabRight', label: 'Move Tab Right', category: 'View', repeatable: true },
  { id: 'view.moveTabToGroupLeft', label: 'Move Tab to Group Left', category: 'View' },
  { id: 'view.moveTabToGroupRight', label: 'Move Tab to Group Right', category: 'View' },
  { id: 'view.moveTabToGroupUp', label: 'Move Tab to Group Above', category: 'View' },
  { id: 'view.moveTabToGroupDown', label: 'Move Tab to Group Below', category: 'View' },
  { id: 'view.pinTab', label: 'Toggle Pin Tab', category: 'View' },
  { id: 'view.copyTabToWindow', label: 'Copy Tab into New Window', category: 'View' },
  {
    id: 'go.focusNavigation',
    label: 'Focus Left Sidebar',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  {
    id: 'go.focusSupport',
    label: 'Focus Right Sidebar',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  {
    id: 'go.focusTerminal',
    label: 'Focus Terminal',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  {
    id: 'go.focusEditor',
    label: 'Focus Active Editor',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  {
    id: 'go.focusNextRegion',
    label: 'Focus Next Workspace Region',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  {
    id: 'go.focusPreviousRegion',
    label: 'Focus Previous Workspace Region',
    category: 'Go',
    menu: 'Go',
    section: 'Regions'
  },
  { id: 'go.search', label: 'Search…', category: 'Go', menu: 'Go' },
  { id: 'go.ideas', label: 'Ideas', category: 'Go', menu: 'Go' },
  { id: 'go.inbox', label: 'Inbox', category: 'Go', menu: 'Go' },
  { id: 'go.project', label: 'Current Project', category: 'Go', menu: 'Go' },
  {
    id: 'go.previousTab',
    label: 'Previous Tab',
    category: 'Go',
    menu: 'Go',
    section: 'Editors',
    repeatable: true
  },
  {
    id: 'go.nextTab',
    label: 'Next Tab',
    category: 'Go',
    menu: 'Go',
    section: 'Editors',
    repeatable: true
  },
  {
    id: 'go.previousGroup',
    label: 'Focus Group Left',
    category: 'Go',
    menu: 'Go',
    section: 'Editors',
    repeatable: true
  },
  {
    id: 'go.nextGroup',
    label: 'Focus Group Right',
    category: 'Go',
    menu: 'Go',
    section: 'Editors',
    repeatable: true
  },
  { id: 'go.groupUp', label: 'Focus Group Above', category: 'Go', repeatable: true },
  { id: 'go.groupDown', label: 'Focus Group Below', category: 'Go', repeatable: true },
  { id: 'go.focusGroup1', label: 'Focus Editor Group 1', category: 'Go' },
  { id: 'go.focusGroup2', label: 'Focus Editor Group 2', category: 'Go' },
  { id: 'go.focusGroup3', label: 'Focus Editor Group 3', category: 'Go' },
  { id: 'go.focusGroup4', label: 'Focus Editor Group 4', category: 'Go' },
  { id: 'go.focusGroup5', label: 'Focus Editor Group 5', category: 'Go' },
  { id: 'go.focusGroup6', label: 'Focus Editor Group 6', category: 'Go' },
  { id: 'go.focusGroup7', label: 'Focus Editor Group 7', category: 'Go' },
  { id: 'go.focusGroup8', label: 'Focus Editor Group 8', category: 'Go' },
  { id: 'go.focusGroup9', label: 'Focus Editor Group 9', category: 'Go' },
  { id: 'go.focusPrimaryPane', label: 'Focus First In-Tab View', category: 'Go' },
  { id: 'go.focusSecondaryPane', label: 'Focus Second In-Tab View', category: 'Go' },
  { id: 'run.stop', label: 'Stop', category: 'Run', menu: 'Run' },
  { id: 'run.retry', label: 'Retry', category: 'Run', menu: 'Run' },
  { id: 'run.accept', label: 'Accept Implementation…', category: 'Run', menu: 'Run' },
  { id: 'terminal.new', label: 'New Terminal', category: 'Terminal', menu: 'Terminal' },
  { id: 'terminal.split', label: 'Split Terminal', category: 'Terminal', menu: 'Terminal' },
  {
    id: 'terminal.close',
    label: 'Close Active Terminal',
    category: 'Terminal',
    menu: 'Terminal'
  },
  { id: 'terminal.clear', label: 'Clear Terminal', category: 'Terminal', menu: 'Terminal' },
  {
    id: 'terminal.previous',
    label: 'Previous Terminal',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Navigation',
    repeatable: true
  },
  {
    id: 'terminal.next',
    label: 'Next Terminal',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Navigation',
    repeatable: true
  },
  {
    id: 'terminal.previousPane',
    label: 'Previous Split Pane',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Navigation',
    repeatable: true
  },
  {
    id: 'terminal.nextPane',
    label: 'Next Split Pane',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Navigation',
    repeatable: true
  },
  {
    id: 'terminal.shell',
    label: 'Select Shell…',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Panel'
  },
  {
    id: 'terminal.maximize',
    label: 'Maximize Panel',
    category: 'Terminal',
    menu: 'Terminal',
    section: 'Panel'
  },
  {
    id: 'terminal.scrollPageUp',
    label: 'Scroll Up a Page',
    category: 'Terminal',
    repeatable: true
  },
  {
    id: 'terminal.scrollPageDown',
    label: 'Scroll Down a Page',
    category: 'Terminal',
    repeatable: true
  },
  { id: 'terminal.scrollToTop', label: 'Scroll to Top', category: 'Terminal' },
  { id: 'terminal.scrollToBottom', label: 'Scroll to Bottom', category: 'Terminal' },
  {
    id: 'terminal.previousCommand',
    label: 'Previous Command (Shell Integration)',
    category: 'Terminal',
    repeatable: true
  },
  {
    id: 'terminal.nextCommand',
    label: 'Next Command (Shell Integration)',
    category: 'Terminal',
    repeatable: true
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
