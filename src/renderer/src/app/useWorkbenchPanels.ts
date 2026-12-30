import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import { isMac } from '../utils/platform'
import type { WorkbenchTabs } from '../components/workbench/useWorkbenchTabs'
import { defaultPanelSizes, type PanelsState, type PanelState } from '../models/windowState'

export type WindowStateAccess = Pick<
  WorkbenchTabs,
  'getWindowState' | 'setWindowState' | 'subscribeValues'
>

export const minimumNavigationWidth = 224
export const minimumSupportWidth = 160
export const minimumTerminalHeight = 120

// Reserve the grid padding, one gap per visible sidebar and the editor.
export function sidebarSpace(width: number, count: number): number {
  return Math.max(0, width - 8 - count * 4 - 320)
}

export function fitPanels(panels: WorkbenchPanels, width: number, height: number): WorkbenchPanels {
  const { navigation, support, terminal } = panels
  const space = sidebarSpace(width, Number(navigation.open) + Number(support.open))
  const left = navigation.open ? Math.max(minimumNavigationWidth, navigation.size) : 0
  const right = support.open ? Math.max(minimumSupportWidth, support.size) : 0
  const leftWidth = Math.min(
    left,
    Math.max(minimumNavigationWidth, space - (support.open ? minimumSupportWidth : 0))
  )
  const rightWidth = Math.min(right, Math.max(minimumSupportWidth, space - leftWidth))
  return {
    navigation: { ...navigation, size: leftWidth },
    support: { ...support, size: rightWidth },
    terminal: {
      ...terminal,
      size:
        terminal.maximized && terminal.open
          ? height - 12
          : Math.min(
              Math.max(minimumTerminalHeight, terminal.size),
              Math.max(minimumTerminalHeight, height - 12)
            )
    }
  }
}

/** A panel at an edge of the window, with its saved size. */
export interface WorkbenchPanel {
  open: boolean
  setOpen: (open: boolean) => void
  defaultSize: number
  toggle: () => void
  size: number
  setSize: (size: number) => void
}

export interface WorkbenchPanels {
  navigation: WorkbenchPanel
  support: WorkbenchPanel
  terminal: WorkbenchPanel & {
    /** Terminals belong to a Project, so without one the panel stays hidden. */
    available: boolean
    maximized: boolean
    setMaximized: (maximized: boolean) => void
  }
}

function useSavedPanel(
  name: keyof typeof defaultPanelSizes,
  panels: PanelsState,
  setPanels: (update: (current: PanelsState) => PanelsState) => void
): WorkbenchPanel {
  const change = useCallback(
    (update: (panel: PanelState) => Partial<PanelState>) =>
      setPanels((current) => ({
        ...current,
        [name]: { ...current[name], ...update(current[name]) }
      })),
    [name, setPanels]
  )
  const setOpen = useCallback((open: boolean) => change(() => ({ open })), [change])
  const setSize = useCallback((size: number) => change(() => ({ size })), [change])
  const toggle = useCallback(() => change(({ open }) => ({ open: !open })), [change])
  return { ...panels[name], defaultSize: defaultPanelSizes[name], setOpen, setSize, toggle }
}

function useSideBarShortcuts(toggleNavigation: () => void, toggleSupport: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
      if (event.repeat || event.shiftKey || event.code !== 'KeyB' || !command) return
      event.preventDefault()
      if (event.altKey) toggleSupport()
      else toggleNavigation()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleNavigation, toggleSupport])
}

/** The panels around the editor as this window saved them, with the commands that toggle them. */
export function useWorkbenchPanels(
  terminalAvailable: boolean,
  { getWindowState, setWindowState, subscribeValues }: WindowStateAccess
): WorkbenchPanels {
  const panels = useSyncExternalStore(subscribeValues, () => getWindowState().panels)
  const setPanels = useCallback(
    (update: (current: PanelsState) => PanelsState) =>
      setWindowState((current) => ({ ...current, panels: update(current.panels) })),
    [setWindowState]
  )
  const setMaximized = useCallback(
    (terminalMaximized: boolean) => setPanels((current) => ({ ...current, terminalMaximized })),
    [setPanels]
  )
  const navigation = useSavedPanel('navigation', panels, setPanels)
  const support = useSavedPanel('support', panels, setPanels)
  const savedTerminal = useSavedPanel('terminal', panels, setPanels)
  const terminal = {
    ...savedTerminal,
    available: terminalAvailable,
    open: savedTerminal.open && terminalAvailable,
    maximized: panels.terminalMaximized,
    setMaximized
  }
  useWorkbenchCommands([
    { id: 'view.navigation', checked: navigation.open, run: navigation.toggle },
    { id: 'view.support', checked: support.open, run: support.toggle },
    {
      id: 'view.terminal',
      checked: terminal.open,
      enabled: terminalAvailable,
      run: terminal.toggle
    }
  ])
  useSideBarShortcuts(navigation.toggle, support.toggle)
  return { navigation, support, terminal }
}
