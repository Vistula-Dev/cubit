import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  attentionEntrySchema,
  type AttentionEntry,
  type AttentionSnapshot
} from '../../shared/attention.ts'
import { reportUnexpectedError } from '../UserFacingError.ts'

export type AttentionSourceReader = () => AttentionEntry[] | Promise<AttentionEntry[]>

const attentionEntriesSchema = z.array(attentionEntrySchema)

/**
 * Derives the current list of items that need the user's attention from registered sources and
 * publishes changes whenever the derived list or its completeness changes.
 */
export class AttentionRegistry {
  private readonly sources = new Map<symbol, AttentionSourceReader>()
  private readonly publish: (snapshot: AttentionSnapshot) => void
  private lastPublished: AttentionSnapshot = { entries: [], incomplete: false }
  private dirty = false
  private scheduled = false
  private publishing = false
  private flushWaiters: Array<() => void> = []

  constructor(publish: (snapshot: AttentionSnapshot) => void = () => {}) {
    this.publish = publish
  }

  addSource(read: AttentionSourceReader): () => void {
    const token = Symbol()
    this.sources.set(token, read)
    this.changed()
    return () => {
      if (this.sources.delete(token)) this.changed()
    }
  }

  changed(): void {
    this.dirty = true
    if (this.scheduled || this.publishing) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      void this.publishLoop()
    })
  }

  async entries(): Promise<AttentionEntry[]> {
    return (await this.snapshot()).entries
  }

  async snapshot(): Promise<AttentionSnapshot> {
    const results = await Promise.all(
      [...this.sources.values()].map(async (read) => {
        try {
          const items = await read()
          return { ok: true as const, items: attentionEntriesSchema.parse(items) }
        } catch (error) {
          reportUnexpectedError(error)
          return { ok: false as const, items: [] as AttentionEntry[] }
        }
      })
    )
    const seen = new Set<string>()
    const entries: AttentionEntry[] = []
    let incomplete = false
    for (const result of results) {
      if (!result.ok) incomplete = true
      for (const entry of result.items) {
        if (seen.has(entry.id)) continue
        seen.add(entry.id)
        entries.push(entry)
      }
    }
    return { entries, incomplete }
  }

  /** Waits until all pending change notifications have been evaluated and published. */
  flush(): Promise<void> {
    if (!this.scheduled && !this.publishing && !this.dirty) return Promise.resolve()
    return new Promise((resolve) => {
      this.flushWaiters.push(resolve)
    })
  }

  private async publishLoop(): Promise<void> {
    if (this.publishing) return
    this.publishing = true
    try {
      while (this.dirty) {
        this.dirty = false
        const current = await this.snapshot()
        if (isDeepStrictEqual(this.lastPublished, current)) continue
        this.lastPublished = current
        try {
          this.publish(current)
        } catch (error) {
          reportUnexpectedError(error)
        }
      }
    } finally {
      this.publishing = false
      const waiters = this.flushWaiters
      this.flushWaiters = []
      for (const resolve of waiters) resolve()
    }
  }
}
