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

function focusTarget(element: Element | null): FocusTarget | undefined {
  if (!(element instanceof HTMLElement)) return undefined
  const region = element.closest<HTMLElement>('[data-window-region]')?.dataset.windowRegion as
    FocusTarget['region'] | undefined
  if (!region) return undefined
  return { region, name: element.matches('[role="tabpanel"]') ? '' : controlName(element) }
}

function activeEditor({ getSession }: Pick<WorkbenchTabs, 'getSession'>): HTMLElement | null {
  const session = getSession()
  const id = activeTabId(session)
  return document.getElementById(`panel-${id}${session.innerFocusedId === id ? '-inner' : ''}`)
}

// shortcut: controls with equal names in one region restore to the first, add an index if it matters.
function findTarget({ region, name }: FocusTarget, editor: HTMLElement | null): HTMLElement | null {
  const root =
    region === 'editor' ? editor : document.querySelector(`[data-window-region="${region}"]`)
  if (!name) return region === 'editor' ? editor : null
  const controls = [...(root?.querySelectorAll<HTMLElement>(focusable) ?? [])]
  return controls.find((element) => controlName(element) === name) ?? null
}

/** Focuses the active editor, then the saved control once it loads, unless the user acts first. */
function restoreFocus(target: FocusTarget, tabs: Pick<WorkbenchTabs, 'getSession'>): () => void {
  const stop = (): void => {
    observer.disconnect()
    clearTimeout(limit)
  }
  const attempt = (): void => {
    if (hasUserInput() || document.activeElement?.closest('[role=dialog]')) return stop()
    const control = findTarget(target, activeEditor(tabs))
    if (!control) return
    control.focus({ preventScroll: true })
    // A control in a hidden panel cannot take the focus.
    if (document.activeElement === control) stop()
  }
  activeEditor(tabs)?.focus({ preventScroll: true })
  const observer = new MutationObserver(attempt)
  observer.observe(document.body, { childList: true, subtree: true })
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
      const focus = focusTarget(event.target as Element)
      if (focus) setWindowState((current) => ({ ...current, focus }))
    }
    document.addEventListener('focusin', record)
    return () => {
      stop?.()
      document.removeEventListener('focusin', record)
    }
  }, [ready, getSession, getWindowState, setWindowState])
}
