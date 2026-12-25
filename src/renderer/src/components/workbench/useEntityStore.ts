import { useCallback, useSyncExternalStore } from 'react'
import type { EntityStore } from './entityStore'

export function useEntityList<T extends { id: string }>(store: EntityStore<T>): T[] {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export function useEntity<T extends { id: string }>(
  store: EntityStore<T>,
  id: string,
  active = true
): T | undefined {
  const subscribe = useCallback(
    (listener: () => void) => (active ? store.subscribeId(id, listener) : () => {}),
    [store, id, active]
  )
  const snapshot = useCallback(() => store.get(id), [store, id])
  return useSyncExternalStore(subscribe, snapshot)
}
