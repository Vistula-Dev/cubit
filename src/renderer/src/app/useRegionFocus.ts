import { useLayoutEffect, useRef } from 'react'
import { workbenchCommands } from '../components/workbench/WorkbenchCommands'
import { useWorkbenchCommands } from '../components/workbench/useWorkbenchCommands'
import type { WorkbenchTabs } from '../components/workbench/useWorkbenchTabs'
import type { WorkbenchPanels } from './useWorkbenchPanels'
import { activeEditor } from './useWindowFocus'

const regions = ['navigation', 'editor', 'support', 'terminal'] as const
type Region = (typeof regions)[number]

function root(region: Region): HTMLElement | null {
  return document.querySelector(`[data-window-region="${region}"]`)
}

export function returnFocus(trigger: Element | null): void {
  if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
  if (document.activeElement !== trigger || trigger === document.body)
    workbenchCommands.execute('go.focusEditor')
}

// A conditionally mounted dialog can disappear before Mantine sees opened=false.
function useDialogFocus(): void {
  useLayoutEffect(() => {
    let previous = document.activeElement
    const dialogs = new Map<Element, Element | null>()
    const observer = new MutationObserver(() => {
      for (const [dialog, trigger] of [...dialogs].reverse()) {
        if (dialog.isConnected) continue
        dialogs.delete(dialog)
        if (document.activeElement !== document.body) continue
        returnFocus(trigger)
      }
      if (!dialogs.size) observer.disconnect()
    })
    const record = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement) || target.closest('[role=menu]')) return
      const dialog = target.closest('[role=dialog]')
      if (dialog && !dialogs.has(dialog)) {
        dialogs.set(dialog, previous)
        observer.observe(document.body, { childList: true, subtree: true })
      }
      previous = target
    }
    document.addEventListener('focusin', record)
    return () => {
      document.removeEventListener('focusin', record)
      observer.disconnect()
    }
  }, [])
}

export function useRegionFocus(
  panels: WorkbenchPanels,
  tabs: Pick<WorkbenchTabs, 'getSession'>
): void {
  useDialogFocus()
  const last = useRef<Region>('editor')
  const editor = useRef<HTMLElement | null>(null)
  const pending = useRef<Region | null>(null)
  useLayoutEffect(() => {
    const remember = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      const region = target.closest<HTMLElement>('[data-window-region]')?.dataset.windowRegion as
        Region | undefined
      if (!region) return
      last.current = region
      if (region === 'editor' && target.closest('[role=tabpanel]')) editor.current = target
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])
  const visible = (region: Region): boolean =>
    region === 'editor' ? !(panels.terminal.open && panels.terminal.maximized) : panels[region].open
  const focus = (region: Region): void => {
    if (!visible(region)) {
      pending.current = region
      if (region === 'editor') panels.terminal.setMaximized(false)
      else panels[region].setOpen(true)
      return
    }
    const container = root(region)
    if (!container) return
    const pane = activeEditor(tabs)
    let target: HTMLElement | null | undefined
    if (region === 'editor') {
      target =
        pane?.contains(editor.current) && editor.current?.checkVisibility() ? editor.current : pane
    } else if (region === 'terminal') {
      target = container.querySelector<HTMLElement>('[data-active-terminal] textarea')
    } else {
      const controls = container.querySelectorAll<HTMLElement>(
        'button:enabled,input:enabled,[tabindex="0"]'
      )
      target = [...controls].find((element) => element.tabIndex >= 0 && element.checkVisibility())
    }
    const destination = target ?? container
    destination.focus({ preventScroll: true })
    if (document.activeElement !== destination && region === 'editor')
      (pane ?? container).focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const requested = pending.current
    if (requested && visible(requested)) {
      pending.current = null
      focus(requested)
    } else if (
      last.current !== 'editor' &&
      !visible(last.current) &&
      !document.activeElement?.closest('[role=dialog]')
    ) {
      focus('editor')
    }
  })
  const cycle = (step: number): void => {
    const available = regions.filter(visible)
    focus(available[(available.indexOf(last.current) + step + available.length) % available.length])
  }
  useWorkbenchCommands([
    { id: 'go.focusNavigation', run: () => focus('navigation') },
    { id: 'go.focusSupport', run: () => focus('support') },
    { id: 'go.focusEditor', run: () => focus('editor') },
    { id: 'go.focusTerminal', enabled: panels.terminal.available, run: () => focus('terminal') },
    { id: 'go.focusNextRegion', run: () => cycle(1) },
    { id: 'go.focusPreviousRegion', run: () => cycle(-1) }
  ])
}
