import { useEffect, useEffectEvent, useRef } from 'react'
import { isMac } from '../../utils/platform'
import { adjacentGroup } from './workbenchActions'
import { activeTabId, moveTab, workbenchGroups, type SplitSide } from '../../models/workbenchTabs'
import { workbenchCommands } from './WorkbenchCommands'
import { isStopShortcut } from './workbenchCommandDefinitions'
import type { WorkbenchTabs } from './useWorkbenchTabs'

const arrowSides: Record<string, SplitSide | undefined> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'top',
  ArrowDown: 'bottom'
}
const chordTimeout = 2000

interface Shortcut {
  event: KeyboardEvent
  tabs: WorkbenchTabs
  /** Ctrl, or Command on macOS. */
  command: boolean
  id: string | null
}

/** The action for the key that follows Ctrl+Shift+K, if there is one. */
function chordAction({ event, tabs, command, id }: Shortcut): (() => void) | undefined {
  const { session } = tabs
  const side = arrowSides[event.key]
  if (id && side && command) {
    const target = adjacentGroup(session, side)
    return target ? () => tabs.drop({ tabId: id }, { groupId: target }) : undefined
  }
  if (id && side) {
    const inner = side === 'right' || side === 'bottom' ? '-inner' : ''
    return () => document.getElementById(`panel-${id}${inner}`)?.focus()
  }
  if (event.key.toLowerCase() === 'm') return () => tabs.maximize(session.activeGroupId)
  if (!id) return undefined
  if (event.code === 'Backslash' && command && event.shiftKey) return () => tabs.splitInside(id)
  switch (event.key.toLowerCase()) {
    case 'w':
      return () => tabs.close(id, 'group')
    case 'enter':
      return () => tabs.pin(id)
    case 'o':
      return () => tabs.detach([id], true)
    default:
      return undefined
  }
}

/** Moves the active tab one place within its group. */
function reorder({ session, setSession }: WorkbenchTabs, id: string, step: 1 | -1): void {
  const siblings = session.tabs.filter((tab) => tab.groupId === session.activeGroupId)
  const index = siblings.findIndex((tab) => tab.id === id)
  if (!siblings[index + step]) return
  const beforeId = siblings[step === 1 ? index + 2 : index - 1]?.id
  setSession((current) => moveTab(current, id, { groupId: current.activeGroupId, beforeId }))
}

function focusNumberedGroup({ session, setSession, focus }: WorkbenchTabs, index: number): void {
  const group = workbenchGroups(session.layout)[index]
  if (group.activeId) focus(group.activeId)
  else setSession((current) => ({ ...current, activeGroupId: group.id }))
}

function commandAction({ event, tabs, id }: Shortcut): (() => void) | undefined {
  const { session } = tabs
  const { key, shiftKey, altKey } = event
  if (shiftKey && !altKey && key.toLowerCase() === 'y')
    return () => tabs.open({ kind: 'inbox' }, true)
  if (shiftKey && key.toLowerCase() === 't') return tabs.reopen
  if (!shiftKey && key === '\\' && id)
    return () =>
      tabs.drop({ tabId: id }, { groupId: session.activeGroupId, side: 'right', copy: true })
  if (/^[1-9]$/.test(key))
    return workbenchGroups(session.layout)[Number(key) - 1]
      ? () => focusNumberedGroup(tabs, Number(key) - 1)
      : undefined
  if (key === 'Tab') return () => tabs.adjacent(shiftKey ? -1 : 1)
  if (key === 'PageUp' || key === 'PageDown') {
    const step = key === 'PageUp' ? -1 : 1
    return () => (shiftKey && id ? reorder(tabs, id, step) : tabs.adjacent(step))
  }
  if (id && (key.toLowerCase() === 'w' || (key === 'F4' && !altKey && !shiftKey)))
    return () => tabs.close(id)
  const side = altKey ? arrowSides[key] : undefined
  return side && adjacentGroup(session, side) ? () => tabs.focusGroup(side) : undefined
}

function shortcutAction(shortcut: Shortcut): (() => void) | undefined {
  const { event, tabs, command } = shortcut
  if (command) return commandAction(shortcut)
  if (!event.altKey || event.shiftKey) return undefined
  // Supporting tabs use the same keys to switch between themselves.
  if (event.target instanceof Element && event.target.closest('[data-supporting-tabs]'))
    return undefined
  if (event.key === 'ArrowRight') return () => tabs.adjacent(1)
  if (event.key === 'ArrowLeft') return () => tabs.adjacent(-1)
  return undefined
}

/** Keyboard control of workspace tabs, including the two-key Ctrl+Shift+K chords. */
export function useWorkbenchTabKeyboard(tabs: WorkbenchTabs): void {
  const chordStarted = useRef(-Infinity)
  const handleKey = useEffectEvent((event: KeyboardEvent): void => {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return
    if (event.target instanceof Element && event.target.closest('[data-terminal-panel]')) return
    if (tabs.pending || document.querySelector('[role="dialog"]')) return
    if (isStopShortcut(event, isMac) && workbenchCommands.execute('run.stop')) {
      chordStarted.current = -Infinity
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const command = event.ctrlKey || event.metaKey
    const shortcut = { event, tabs, command, id: activeTabId(tabs.session) }
    const inChord = event.timeStamp - chordStarted.current < chordTimeout
    chordStarted.current = -Infinity
    const startsChord =
      command && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k' && shortcut.id
    const action =
      (inChord ? chordAction(shortcut) : undefined) ??
      (startsChord
        ? () => {
            chordStarted.current = event.timeStamp
          }
        : shortcutAction(shortcut))
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    action()
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => handleKey(event)
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [])
}
