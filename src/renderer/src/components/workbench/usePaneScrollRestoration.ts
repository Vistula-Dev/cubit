import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

/** Keeps the saved position as content loads, until the user interacts with the pane. */
export function usePaneScrollRestoration(
  active: boolean,
  savedScroll: unknown
): {
  pane: RefObject<HTMLDivElement | null>
  userControlled: RefObject<boolean>
  takeControl: () => void
} {
  const pane = useRef<HTMLDivElement>(null)
  const userControlled = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  const takeControl = useCallback((): void => {
    userControlled.current = true
    stop.current?.()
    stop.current = null
  }, [])

  useLayoutEffect(() => {
    const viewport = pane.current
    if (!active || !viewport || userControlled.current) return
    const target =
      typeof savedScroll === 'number' && Number.isFinite(savedScroll) ? Math.max(0, savedScroll) : 0
    const restore = (): boolean => {
      viewport.scrollTop = target
      return viewport.scrollTop >= target - 0.5
    }
    if (target === 0) {
      restore()
      takeControl()
      return
    }

    let frame: number | null = null
    const attempt = (): void => {
      if (!restore()) {
        if (frame !== null) cancelAnimationFrame(frame)
        frame = null
        return
      }
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        restore()
      })
    }
    const sizes = new ResizeObserver(attempt)
    const observeChildren = (): void => {
      sizes.disconnect()
      sizes.observe(viewport)
      for (const child of viewport.children) sizes.observe(child)
      attempt()
    }
    const children = new MutationObserver(observeChildren)
    const cleanup = (): void => {
      sizes.disconnect()
      children.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
    }
    stop.current = cleanup
    children.observe(viewport, { childList: true })
    observeChildren()
    return () => {
      cleanup()
      if (stop.current === cleanup) stop.current = null
    }
  }, [active, pane, savedScroll, takeControl])

  return { pane, userControlled, takeControl }
}
