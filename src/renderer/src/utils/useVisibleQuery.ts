import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { watchQuery } from './watchQuery'
import { sameSnapshot } from './snapshotStore'

/**
 * One request at a time, including across visibility and query changes. Returns null until the
 * result for the current key. A new revision reads again but keeps the last result until then.
 */
export function useVisibleQuery<T>(
  key: string,
  read: () => Promise<T>,
  enabled: boolean,
  intervalMs?: number,
  revision?: string | number
): T | null {
  const [result, setResult] = useState<{ key: string; value: T } | null>(null)
  const pending = useRef<Promise<T> | null>(null)
  const load = useEffectEvent(read)
  const receive = useEffectEvent((value: T) => {
    if (result?.key !== key || !sameSnapshot(result.value, value)) setResult({ key, value })
  })
  useEffect(() => {
    if (!enabled) return
    return watchQuery(
      pending,
      () => load(),
      (value) => receive(value),
      intervalMs
    )
  }, [key, intervalMs, enabled, revision])
  return result?.key === key ? result.value : null
}
