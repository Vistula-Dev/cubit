import { useEffect, useRef, type RefObject } from 'react'
import type { SpecificationNavigation, SpecificationPart } from './SpecificationNavigation'

const partAttribute = 'data-specification-part'
/** How far below the top edge a heading may be to count as the one being read. */
const readingLine = 48

export function findSpecificationPart(
  root: HTMLElement | null,
  part: SpecificationPart
): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`[${partAttribute}="${CSS.escape(part)}"]`) ?? null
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

/** Follows which part of the document is being read, and goes to a part on request. */
export function useSpecificationReading(navigation: SpecificationNavigation): {
  root: RefObject<HTMLDivElement | null>
  goTo: (part: SpecificationPart) => void
} {
  const root = useRef<HTMLDivElement>(null)
  // The last parts of a document cannot reach the top, so a jump names its part itself.
  const jumpedTo = useRef<number | null>(null)
  useEffect(() => {
    const element = root.current
    const host = element && scrollParent(element)
    if (!host) return
    const update = (): void => {
      if (!host.clientHeight || host.scrollTop === jumpedTo.current) return
      jumpedTo.current = null
      const part = partAtTop(element, host)
      if (part) navigation.read(part)
    }
    host.addEventListener('scroll', update, { passive: true })
    // Also runs at once, and when a hidden view is shown.
    const resized = new ResizeObserver(update)
    resized.observe(element)
    return () => {
      host.removeEventListener('scroll', update)
      resized.disconnect()
    }
  }, [navigation])
  const goTo = (part: SpecificationPart): void => {
    const target = findSpecificationPart(root.current, part)
    if (!target) return
    target.scrollIntoView({ block: 'start' })
    target.focus({ preventScroll: true })
    jumpedTo.current = scrollParent(target)?.scrollTop ?? null
    navigation.read(part)
  }
  return { root, goTo }
}
