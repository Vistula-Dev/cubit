import { useEffect, useRef, type RefObject } from 'react'
import type { Place } from '../../../../shared/place'
import { usePlaceRequest, usePlaceRequests } from './placeContext'

const highlightMs = 3000
let clearHighlight: (() => void) | null = null

/** Unfolds, scrolls to, focuses and briefly highlights an element. */
export function reveal(element: HTMLElement): void {
  clearHighlight?.()
  let section = element.closest('details')
  while (section) {
    section.open = true
    section = section.parentElement?.closest('details') ?? null
  }
  element.scrollIntoView({ block: 'center' })
  const control = element.matches('fieldset')
    ? element.querySelector<HTMLElement>('input, textarea')
    : null
  const focused = control ?? element
  if (!control && !element.hasAttribute('tabindex')) element.tabIndex = -1
  // A dialog that is still opening moves the focus to the element with this attribute.
  focused.setAttribute('data-autofocus', '')
  focused.focus({ preventScroll: true })
  element.setAttribute('data-place-highlight', '')
  const timer = setTimeout(() => clearHighlight?.(), highlightMs)
  clearHighlight = () => {
    clearTimeout(timer)
    clearHighlight = null
    focused.removeAttribute('data-autofocus')
    element.removeAttribute('data-place-highlight')
  }
}

/** Request and activity places name the same record. */
function placeKey(place: Place): string {
  const record = place.kind === 'request' ? { ...place, kind: 'activity' } : place
  return JSON.stringify(Object.entries(record).sort())
}

/**
 * Connects an element to a place. Opening the place unfolds, scrolls to, focuses and highlights the
 * element once. A new kind of place must also be listed in `kindsWithTarget`.
 */
export function usePlaceTarget<Target extends HTMLElement>(place: Place): RefObject<Target | null> {
  const ref = useRef<Target>(null)
  const requests = usePlaceRequests()
  const key = placeKey(place)
  const request = usePlaceRequest((requested) => placeKey(requested) === key)
  // Runs after every draw, because the element can appear later than the request.
  useEffect(() => {
    if (request && ref.current && requests.arrive(request)) reveal(ref.current)
  })
  return ref
}
