import { useEffect, useState, type RefObject } from 'react'

export interface TabScrollEdges {
  left: boolean
  right: boolean
}

export function useTabStripOverflow(
  viewport: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  order: string
): TabScrollEdges {
  const [edges, setEdges] = useState<TabScrollEdges>({ left: false, right: false })
  useEffect(() => {
    const element = viewport.current
    if (!enabled || !element) return
    const update = (): void => {
      const left = element.scrollLeft > 1
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1
      setEdges((current) =>
        current.left === left && current.right === right ? current : { left, right }
      )
    }
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey) return
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      const previous = element.scrollLeft
      element.scrollLeft +=
        delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1)
      if (previous !== element.scrollLeft) event.preventDefault()
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    element.addEventListener('scroll', update)
    element.addEventListener('wheel', wheel, { passive: false })
    update()
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', update)
      element.removeEventListener('wheel', wheel)
    }
  }, [viewport, enabled, order])
  return edges
}
