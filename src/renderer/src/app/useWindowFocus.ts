import { useEffect } from 'react'
import type { WorkbenchTabs } from '../components/workbench/useWorkbenchTabs'
import { activeTabId } from '../models/workbenchTabs'
import type { FocusTarget } from '../models/windowState'
import { hasUserInput } from '../utils/userInput'

const focusable =
  'button, input, textarea, select, summary, a[href], [contenteditable="true"], [tabindex]'
const restoreLimitMs = 5000

function controlName(element: HTMLElement): string {
  const label = 'labels' in element ? (element.labels as NodeListOf<Element> | null)?.[0] : null
  const name = element.getAttribute('aria-label') ?? (label ?? element).textContent
  return name.trim().slice(0, 200)
}

type SessionReader = Pick<WorkbenchTabs, 'getSession'>

export function activeEditor({ getSession }: SessionReader): HTMLElement | null {
  const session = getSession()
  const id = activeTabId(session)
  return document.getElementById(`panel-${id}${session.innerFocusedId === id ? '-inner' : ''}`)
}

/** The controls of a region that share a name, in document order. */
function namedControls(
  region: FocusTarget['region'],
  name: string,
  tabs: SessionReader
): HTMLElement[] {
  const root =
    region === 'editor'
      ? activeEditor(tabs)
      : document.querySelector(`[data-window-region="${region === 'tabs' ? 'editor' : region}"]`)
  return [...(root?.querySelectorAll<HTMLElement>(focusable) ?? [])].filter(
    (element) =>
      controlName(element) === name && (region !== 'tabs' || !element.closest('[role="tabpanel"]'))
  )
}

function focusTarget(element: Element | null, tabs: SessionReader): FocusTarget | undefined {
  const root = element?.closest<HTMLElement>('[data-window-region]')
  if (!root || !(element instanceof HTMLElement)) return undefined
  if (element.matches('[role="tabpanel"]')) return { region: 'editor', name: '', index: 0 }
  const inStrip = root.dataset.windowRegion === 'editor' && !element.closest('[role="tabpanel"]')
  const region = inStrip ? 'tabs' : (root.dataset.windowRegion as FocusTarget['region'])
  const name = controlName(element)
  return { region, name, index: Math.max(0, namedControls(region, name, tabs).indexOf(element)) }
}

/** Focuses the active editor, then the saved control once it loads, unless the user acts first. */
function restoreFocus({ region, name, index }: FocusTarget, tabs: SessionReader): () => void {
  const stop = (): void => {
    observer.disconnect()
    clearTimeout(limit)
  }
  const attempt = (): void => {
    if (hasUserInput() || document.activeElement?.closest('[role=dialog]')) return stop()
    const control = name ? namedControls(region, name, tabs)[index] : activeEditor(tabs)
    control?.focus({ preventScroll: true })
    // A control in a hidden panel cannot take the focus.
    if (control && document.activeElement === control) return stop()
    if (document.activeElement === document.body) activeEditor(tabs)?.focus({ preventScroll: true })
  }
  const observer = new MutationObserver(attempt)
  // A view that replaces a removed one only loses its `hidden` attribute.
  observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['hidden'] })
  const limit = setTimeout(stop, restoreLimitMs)
  attempt()
  return stop
}

/** Remembers which control of this window had the focus and returns to it after a restart. */
export function useWindowFocus(
  ready: boolean,
  { getSession, getWindowState, setWindowState }: WorkbenchTabs
): void {
  useEffect(() => {
    if (!ready) return
    const saved = getWindowState().focus
    const stop = saved && restoreFocus(saved, { getSession })
    const record = (event: FocusEvent): void => {
      // Views that focus themselves while loading must not replace the saved target.
      if (!hasUserInput()) return
      const focus = focusTarget(event.target as Element, { getSession })
      if (focus) setWindowState((current) => ({ ...current, focus }))
    }
    document.addEventListener('focusin', record)
    return () => {
      stop?.()
      document.removeEventListener('focusin', record)
    }
  }, [ready, getSession, getWindowState, setWindowState])
}
