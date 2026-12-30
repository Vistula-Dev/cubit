/** IPC snapshots contain only JSON objects, arrays and primitives. */
export function sameSnapshot(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (
    !left ||
    !right ||
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    Array.isArray(left) !== Array.isArray(right)
  )
    return false
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) =>
        Object.hasOwn(right, key) && sameSnapshot(Reflect.get(left, key), Reflect.get(right, key))
    )
  )
}

interface SnapshotStore<T> {
  getSnapshot: () => T
  subscribe: (listener: () => void) => () => void
}
export function snapshotStore<T>(
  initial: T,
  listen: (update: (value: T) => void) => () => void,
  read: () => Promise<T>,
  unavailable: (value: T) => T
): SnapshotStore<T> {
  const listeners = new Set<() => void>()
  let snapshot = initial
  let disconnect: () => void
  const update = (value: T): void => {
    if (sameSnapshot(snapshot, value)) return
    snapshot = value
    for (const listener of listeners) listener()
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) {
        // Subscribe before reading. An event supersedes even an identical initial snapshot.
        let pending = true
        const stop = listen((value) => {
          pending = false
          update(value)
        })
        void read().then(
          (value) => {
            if (pending) update(value)
          },
          () => {
            if (pending) update(unavailable(snapshot))
          }
        )
        disconnect = () => {
          pending = false
          stop()
        }
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) disconnect()
      }
    }
  }
}
