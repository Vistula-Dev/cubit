import type { WorkbenchCommandId } from '../workbenchCommandDefinitions.ts'
import type { KeybindingRule } from './keybindings.ts'

/** Accepts both Command and Ctrl on macOS for terminal panel actions (Command is primary for display). */
function terminalMacCompat(
  key: string,
  command: WorkbenchCommandId,
  when?: string
): readonly KeybindingRule[] {
  const mac = key.replace(/^ctrl\+/, 'cmd+')
  return [
    { key, mac, command, when },
    { key: '', mac: key, command, when }
  ]
}

/**
 * Default platform keybindings for every bound workbench command.
 * Preserves today's shortcuts; later bindings win when multiple rules match.
 */
export const defaultKeybindings: readonly KeybindingRule[] = [
  // Native text-editing shortcuts (displayed in menus, left to the browser/editor).
  { key: 'ctrl+z', mac: 'cmd+z', command: 'edit.undo', native: true },
  { key: 'ctrl+shift+z', mac: 'cmd+shift+z', command: 'edit.redo', native: true },
  { key: 'ctrl+x', mac: 'cmd+x', command: 'edit.cut', native: true },
  { key: 'ctrl+c', mac: 'cmd+c', command: 'edit.copy', native: true },
  { key: 'ctrl+v', mac: 'cmd+v', command: 'edit.paste', native: true },
  { key: 'ctrl+a', mac: 'cmd+a', command: 'edit.selectAll', native: true },

  // Global navigation, preferences, and panels.
  { key: 'ctrl+,', mac: 'cmd+,', command: 'file.settings' },
  { key: 'ctrl+p', mac: 'cmd+p', command: 'go.search' },
  { key: 'ctrl+b', mac: 'cmd+b', command: 'view.navigation' },
  { key: 'ctrl+0', mac: 'cmd+0', command: 'go.focusNavigation', when: '!dialogOpen' },
  { key: 'f6', command: 'go.focusNextRegion', when: '!dialogOpen' },
  { key: 'shift+f6', command: 'go.focusPreviousRegion', when: '!dialogOpen' },
  { key: 'ctrl+alt+b', mac: 'cmd+alt+b', command: 'view.support' },
  { key: 'ctrl+`', command: 'view.terminal' },
  { key: 'ctrl+j', mac: 'cmd+j', command: 'view.terminal' },
  ...terminalMacCompat('ctrl+shift+`', 'terminal.new'),

  // Workbench tabs and editor groups (inactive while terminal has focus).
  { key: 'ctrl+shift+y', mac: 'cmd+shift+y', command: 'go.inbox', when: '!terminalFocus' },
  {
    key: 'alt+backspace',
    mac: 'ctrl+escape',
    command: 'run.stop',
    when: 'runningAgent && !terminalFocus'
  },
  { key: 'ctrl+w', mac: 'cmd+w', command: 'file.close', when: '!terminalFocus' },
  { key: 'ctrl+f4', mac: 'cmd+f4', command: 'file.close', when: '!terminalFocus' },
  { key: 'ctrl+shift+t', mac: 'cmd+shift+t', command: 'file.reopen', when: '!terminalFocus' },
  // Keep Ctrl+Tab on macOS rather than overriding the OS Cmd+Tab app switcher.
  { key: 'ctrl+tab', command: 'go.nextTab', when: '!terminalFocus' },
  { key: 'ctrl+pagedown', command: 'go.nextTab', when: '!terminalFocus' },
  {
    key: 'alt+right',
    command: 'go.nextTab',
    when: '!terminalFocus && !supportingTabsFocus && !textInputFocus'
  },
  { key: 'ctrl+shift+tab', command: 'go.previousTab', when: '!terminalFocus' },
  { key: 'ctrl+pageup', command: 'go.previousTab', when: '!terminalFocus' },
  {
    key: 'alt+left',
    command: 'go.previousTab',
    when: '!terminalFocus && !supportingTabsFocus && !textInputFocus'
  },
  {
    key: 'ctrl+shift+pagedown',
    mac: 'cmd+shift+pagedown',
    command: 'view.moveTabRight',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+pageup',
    mac: 'cmd+shift+pageup',
    command: 'view.moveTabLeft',
    when: '!terminalFocus'
  },
  { key: 'ctrl+\\', mac: 'cmd+\\', command: 'view.split', when: '!terminalFocus' },
  {
    key: 'ctrl+alt+left',
    mac: 'cmd+alt+left',
    command: 'go.previousGroup',
    when: '!terminalFocus'
  },
  { key: 'ctrl+alt+right', mac: 'cmd+alt+right', command: 'go.nextGroup', when: '!terminalFocus' },
  { key: 'ctrl+alt+up', mac: 'cmd+alt+up', command: 'go.groupUp', when: '!terminalFocus' },
  { key: 'ctrl+alt+down', mac: 'cmd+alt+down', command: 'go.groupDown', when: '!terminalFocus' },
  { key: 'ctrl+1', mac: 'cmd+1', command: 'go.focusGroup1', when: '!terminalFocus' },
  { key: 'ctrl+2', mac: 'cmd+2', command: 'go.focusGroup2', when: '!terminalFocus' },
  { key: 'ctrl+3', mac: 'cmd+3', command: 'go.focusGroup3', when: '!terminalFocus' },
  { key: 'ctrl+4', mac: 'cmd+4', command: 'go.focusGroup4', when: '!terminalFocus' },
  { key: 'ctrl+5', mac: 'cmd+5', command: 'go.focusGroup5', when: '!terminalFocus' },
  { key: 'ctrl+6', mac: 'cmd+6', command: 'go.focusGroup6', when: '!terminalFocus' },
  { key: 'ctrl+7', mac: 'cmd+7', command: 'go.focusGroup7', when: '!terminalFocus' },
  { key: 'ctrl+8', mac: 'cmd+8', command: 'go.focusGroup8', when: '!terminalFocus' },
  { key: 'ctrl+9', mac: 'cmd+9', command: 'go.focusGroup9', when: '!terminalFocus' },

  // Two-key Ctrl+Shift+K chords for workspace tabs (inactive while terminal has focus).
  {
    key: 'ctrl+shift+k ctrl+left',
    mac: 'cmd+shift+k cmd+left',
    command: 'view.moveTabToGroupLeft',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k ctrl+right',
    mac: 'cmd+shift+k cmd+right',
    command: 'view.moveTabToGroupRight',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k ctrl+up',
    mac: 'cmd+shift+k cmd+up',
    command: 'view.moveTabToGroupUp',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k ctrl+down',
    mac: 'cmd+shift+k cmd+down',
    command: 'view.moveTabToGroupDown',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k left',
    mac: 'cmd+shift+k left',
    command: 'go.focusPrimaryPane',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k up',
    mac: 'cmd+shift+k up',
    command: 'go.focusPrimaryPane',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k right',
    mac: 'cmd+shift+k right',
    command: 'go.focusSecondaryPane',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k down',
    mac: 'cmd+shift+k down',
    command: 'go.focusSecondaryPane',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k m',
    mac: 'cmd+shift+k m',
    command: 'view.maximize',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k ctrl+shift+\\',
    mac: 'cmd+shift+k cmd+shift+\\',
    command: 'view.splitInside',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k w',
    mac: 'cmd+shift+k w',
    command: 'file.closeGroup',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k enter',
    mac: 'cmd+shift+k enter',
    command: 'view.pinTab',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k shift+enter',
    mac: 'cmd+shift+k shift+enter',
    command: 'view.pinTab',
    when: '!terminalFocus'
  },
  {
    key: 'ctrl+shift+k o',
    mac: 'cmd+shift+k o',
    command: 'view.copyTabToWindow',
    when: '!terminalFocus'
  },

  // Terminal panel shortcuts active anywhere while the panel is open.
  ...terminalMacCompat('ctrl+shift+5', 'terminal.split', 'terminalOpen'),
  ...terminalMacCompat('ctrl+shift+j', 'terminal.maximize', 'terminalOpen'),

  // Terminal shortcuts active while focus is inside the terminal panel.
  ...terminalMacCompat('ctrl+shift+w', 'terminal.close', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+c', 'terminal.copy', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+v', 'terminal.paste', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+a', 'terminal.selectAll', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+k', 'terminal.clear', 'terminalFocus'),
  ...terminalMacCompat('ctrl+pageup', 'terminal.previous', 'terminalFocus'),
  ...terminalMacCompat('ctrl+pagedown', 'terminal.next', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+[', 'terminal.previousPane', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+]', 'terminal.nextPane', 'terminalFocus'),
  { key: 'shift+pageup', command: 'terminal.scrollPageUp', when: 'terminalFocus' },
  { key: 'shift+pagedown', command: 'terminal.scrollPageDown', when: 'terminalFocus' },
  ...terminalMacCompat('ctrl+shift+home', 'terminal.scrollToTop', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+end', 'terminal.scrollToBottom', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+up', 'terminal.previousCommand', 'terminalFocus'),
  ...terminalMacCompat('ctrl+shift+down', 'terminal.nextCommand', 'terminalFocus')
]
