/** Renderer projection of records owned by the main process. */
export class EntityStore<T extends { id: string }> {
  private items: T[] = []
  private byId = new Map<string, T>()
  private listeners = new Set<() => void>()
  private idListeners = new Map<string, Set<() => void>>()

  getSnapshot = (): T[] => this.items
  get = (id: string): T | undefined => this.byId.get(id)
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  subscribeId = (id: string, listener: () => void): (() => void) => {
    const listeners = this.idListeners.get(id) ?? new Set<() => void>()
    listeners.add(listener)
    this.idListeners.set(id, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) this.idListeners.delete(id)
    }
  }
  replace(next: T[]): void {
    const previous = this.byId
    const byId = new Map<string, T>()
    const items = next.map((item) => {
      const old = previous.get(item.id)
      const value = old && JSON.stringify(old) === JSON.stringify(item) ? old : item
      byId.set(item.id, value)
      return value
    })
    if (
      items.length === this.items.length &&
      items.every((item, index) => item === this.items[index])
    )
      return
    this.byId = byId
    this.items = items
    this.listeners.forEach((listener) => listener())
    for (const id of new Set([...previous.keys(), ...byId.keys()])) {
      if (previous.get(id) !== byId.get(id))
        this.idListeners.get(id)?.forEach((listener) => listener())
    }
  }
  update(change: (items: T[]) => T[]): void {
    this.replace(change(this.items))
  }
}
