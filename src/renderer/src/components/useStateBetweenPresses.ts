import { useLayoutEffect, useState } from 'react'
import type { JsonValue } from '../../../shared/drafts'
import { sameValue } from '../../../shared/sameValue'

let pressed = false
const waiting = new Set<() => void>()

window.addEventListener('pointerdown', () => (pressed = true), true)
for (const type of ['pointerup', 'pointercancel', 'blur'])
  window.addEventListener(
    type,
    ({ target }) => {
      // Fields also report that they lost the focus, which happens in the middle of a press.
      if (type === 'blur' && target !== window) return
      // The click of this press follows in the same task, and must still find its element in place.
      setTimeout(() => {
        pressed = false
        for (const show of waiting) show()
        waiting.clear()
      })
    },
    true
  )

/**
 * The latest value, or while a mouse button is down the one from before. Pressing a button takes
 * the focus from a field, which saves it. A status that appeared at once could move the button away
 * before the click.
 */
export function useStateBetweenPresses<Value extends JsonValue>(value: Value): Value {
  const [shown, setShown] = useState(value)
  const current = sameValue(shown, value)
  useLayoutEffect(() => {
    if (current) return
    const show = (): void => setShown(value)
    if (!pressed) return show()
    waiting.add(show)
    return () => void waiting.delete(show)
  })
  return shown
}
