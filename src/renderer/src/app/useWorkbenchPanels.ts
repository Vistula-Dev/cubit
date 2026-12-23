import { useCallback, useEffect } from 'react'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import { isMac } from '../utils/platform'
import { savedFlag, savedNumber } from '../utils/savedValues'
import { useSavedState } from '../utils/useSavedState'

export const minimumNavigationWidth = 224

/** A panel at an edge of the window, with its saved size. */
export interface WorkbenchPanel {
  open: boolean
  setOpen: (open: boolean) => void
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
  openKey: string,
  sizeKey: string,
  initial: { open: boolean; size: number }
): WorkbenchPanel {
  const [open, setOpen] = useSavedState(openKey, savedFlag, initial.open)
  const [size, setSize] = useSavedState(sizeKey, savedNumber, initial.size)
  const toggle = useCallback(() => setOpen((current) => !current), [setOpen])
  return { open, setOpen, toggle, size, setSize }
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

/** The saved state of the panels around the editor, with the commands and shortcuts that toggle them. */
export function useWorkbenchPanels(terminalAvailable: boolean): WorkbenchPanels {
  const navigation = useSavedPanel('workspace-navigationOpen', 'workspace-navigationWidth', {
    open: true,
    size: minimumNavigationWidth
  })
  const support = useSavedPanel('workspace-supportOpen', 'workspace-supportWidth', {
    open: true,
    size: 288
  })
  const savedTerminal = useSavedPanel('workspace-terminalOpen', 'workspace-terminalHeight', {
    open: false,
    size: 192
  })
  const [maximized, setMaximized] = useSavedState('workspace-terminalMaximized', savedFlag, false)
  const terminal = {
    ...savedTerminal,
    available: terminalAvailable,
    open: savedTerminal.open && terminalAvailable,
    maximized,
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
