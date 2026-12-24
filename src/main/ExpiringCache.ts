/** Shares what was loaded for a key for a limited time, also while it loads. Failures are not kept. */
export class ExpiringCache<Value> {
  private readonly lifetime: number
  private readonly entries = new Map<string, { value: Promise<Value>; expiresAt: number }>()

  constructor(milliseconds: number) {
    this.lifetime = milliseconds
  }

  get(key: string, load: () => Promise<Value>): Promise<Value> {
    const now = Date.now()
    for (const [other, { expiresAt }] of this.entries)
      if (expiresAt <= now) this.entries.delete(other)
    const current = this.entries.get(key)
    if (current) return current.value
    const entry = { value: load(), expiresAt: now + this.lifetime }
    this.entries.set(key, entry)
    entry.value.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key)
    })
    return entry.value
  }

  delete(key: string): void {
    this.entries.delete(key)
  }

  clear(): void {
    this.entries.clear()
  }
}
