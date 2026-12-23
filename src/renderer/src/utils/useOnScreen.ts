import { useCallback, useRef, useState } from 'react'

/**
 * Whether an element is scrolled into view. Mantine's useIntersection reads the oldest of several
 * queued changes, so an element that left and came back in one frame stays marked as hidden.
 */
export function useOnScreen(): { ref: (element: Element | null) => void; onScreen: boolean } {
  const [onScreen, setOnScreen] = useState(false)
  const observer = useRef<IntersectionObserver | null>(null)
  const ref = useCallback((element: Element | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!element) {
      setOnScreen(false)
      return
    }
    observer.current = new IntersectionObserver((entries) =>
      setOnScreen(entries.at(-1)!.isIntersecting)
    )
    observer.current.observe(element)
  }, [])
  return { ref, onScreen }
}
