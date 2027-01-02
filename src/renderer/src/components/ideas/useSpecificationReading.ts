import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { SpecificationNavigation, SpecificationPart } from './SpecificationNavigation'

const partAttribute = 'data-specification-part'
/** How far below the top edge a heading may be to count as the one being read. */
const readingLine = 48

function findPart(root: HTMLElement, part: SpecificationPart): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[${partAttribute}="${CSS.escape(part)}"]`)
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement
  while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY))
    parent = parent.parentElement
  return parent
}

function partAtTop(root: HTMLElement, host: HTMLElement): SpecificationPart | null {
  const line = host.getBoundingClientRect().top + readingLine
  const parts = [...root.querySelectorAll<HTMLElement>(`[${partAttribute}]`)]
  const part = parts.findLast((element) => element.getBoundingClientRect().top <= line) ?? parts[0]
  return part?.getAttribute(partAttribute) ?? null
}

function goToPart(root: HTMLElement, host: HTMLElement, part: SpecificationPart): boolean {
  const target = findPart(root, part)
  if (!target) return false
  target.scrollIntoView({ block: 'start' })
  target.focus({ preventScroll: true })
  return host.clientHeight > 0
}

/** Follows which part of the document is being read, and goes to a part on request. */
export function useSpecificationReading(navigation: SpecificationNavigation): {
  root: RefObject<HTMLDivElement | null>
  goTo: (part: SpecificationPart) => void
} {
  const root = useRef<HTMLDivElement>(null)
  // The last parts of a document cannot reach the top, so a jump names its part itself.
  const jump = useRef<{ part: SpecificationPart; scrollTop: number } | null>(null)
  const goTo = useCallback(
    (part: SpecificationPart): void => {
      const element = root.current
      const host = element && scrollParent(element)
      if (!host || !goToPart(element, host, part)) return
      jump.current = { part, scrollTop: host.scrollTop }
      navigation.setReading(part)
    },
    [navigation]
  )
  useEffect(() => {
    const element = root.current
    const host = element && scrollParent(element)
    if (!host) return
    const update = (): void => {
      if (!host.clientHeight) return
      if (host.scrollTop === jump.current?.scrollTop && findPart(element, jump.current.part)) return
      jump.current = null
      const part = partAtTop(element, host)
      if (part) navigation.setReading(part)
    }
    host.addEventListener('scroll', update, { passive: true })
    // Also runs at once, and when a hidden view is shown.
    const resized = new ResizeObserver(() => {
      const returning = host.clientHeight ? navigation.takeReturn() : null
      if (returning) goTo(returning)
      update()
    })
    resized.observe(element)
    return () => {
      host.removeEventListener('scroll', update)
      resized.disconnect()
    }
  }, [navigation, goTo])
  return { root, goTo }
}
