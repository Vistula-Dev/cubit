import type { z } from 'zod'
import {
  draftSchema,
  type Draft,
  type DraftOwner,
  type DraftsAPI,
  type JsonValue
} from '../../../../shared/drafts.ts'
import { SettleTimer } from '../workbench/SettleTimer.ts'

export type DraftSaveState = 'saved' | 'saving' | 'failed'

export interface DurableDraftSnapshot<T> {
  value: T
  state: DraftSaveState
  conflict: Draft | null
}

function buildDraft(key: string, owner: DraftOwner, value: unknown): Draft | null {
  const parsed = draftSchema.safeParse({
    ...owner,
    key,
    value: value as JsonValue,
    baseRevision: owner.baseRevision ?? null,
    updatedAt: new Date().toISOString()
  })
  return parsed.success ? parsed.data : null
}

/** Manages debounced persistence, conflict handling, and cancellation for one durable draft key. */
export class DurableDraftController<T> {
  private key: string
  private schema: z.ZodType<T>
  private fallback: T
  private owner: DraftOwner
  private readonly api: DraftsAPI
  private readonly timer = new SettleTimer(() => void this.persist(false))
  private readonly listeners = new Set<() => void>()
  private snapshot: DurableDraftSnapshot<T>
  private knownUpdatedAt: string | null = null
  private dirty = false
  private editVersion = 0
  private generation = 0
  private loadPromise: Promise<void> | undefined
  private inFlightPromise: Promise<void> | undefined
  private unsubscribeChanged: (() => void) | undefined

  constructor(key: string, schema: z.ZodType<T>, fallback: T, owner: DraftOwner, api: DraftsAPI) {
    this.key = key
    this.schema = schema
    this.fallback = fallback
    this.owner = owner
    this.api = api
    this.snapshot = { value: fallback, state: 'saved', conflict: null }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): DurableDraftSnapshot<T> => this.snapshot

  updateConfig(schema: z.ZodType<T>, fallback: T, owner: DraftOwner): void {
    this.schema = schema
    this.fallback = fallback
    this.owner = owner
  }

  connect(key: string): void {
    if (key !== this.key) {
      this.flushDetached()
      this.key = key
      this.timer.cancel()
      this.generation++
      this.knownUpdatedAt = null
      this.dirty = false
      this.editVersion = 0
      this.loadPromise = undefined
      this.inFlightPromise = undefined
      this.setSnapshot(this.fallback, 'saved', null)
    }
    this.unsubscribeChanged?.()
    this.unsubscribeChanged = this.api.onChanged((event) => {
      if (this.dirty || this.timer.pending || this.inFlightPromise) return
      const summary = event.drafts.find((draft) => draft.key === this.key)
      if (!summary) {
        if (this.knownUpdatedAt !== null) {
          this.knownUpdatedAt = null
          this.setSnapshot(this.fallback, 'saved', null)
        }
        return
      }
      if (summary.updatedAt !== this.knownUpdatedAt) {
        this.startLoad()
      }
    })
    this.startLoad()
  }

  disconnect(): void {
    this.unsubscribeChanged?.()
    this.unsubscribeChanged = undefined
    this.flushDetached()
  }

  setValue = (next: T | ((current: T) => T)): void => {
    const value =
      typeof next === 'function' ? (next as (current: T) => T)(this.snapshot.value) : next
    if (Object.is(value, this.snapshot.value)) return
    this.editVersion++
    this.dirty = true
    this.setSnapshot(value, 'saving', null)
    this.timer.schedule()
  }

  clear = async (): Promise<void> => {
    this.timer.cancel()
    const clearGeneration = ++this.generation
    const key = this.key
    this.dirty = false
    this.editVersion++
    this.knownUpdatedAt = null
    this.setSnapshot(this.fallback, 'saved', null)

    const priorSave = this.inFlightPromise
    if (priorSave) await priorSave.catch(() => undefined)
    if (!this.isCurrent(clearGeneration, key)) return

    let removed = false
    try {
      const reply = await this.api.request({ action: 'remove', key })
      removed = reply.ok
    } catch {
      removed = false
    }
    if (!removed && this.isCurrent(clearGeneration, key)) {
      this.setSnapshot(this.snapshot.value, 'failed', null)
    }
  }

  flush = async (): Promise<void> => {
    if (this.timer.pending) {
      this.timer.cancel()
      await this.persist(true)
      return
    }
    if (this.dirty) {
      await this.persist(true)
      return
    }
    if (this.inFlightPromise) {
      await this.inFlightPromise
    }
  }

  private isCurrent(generation: number, key: string): boolean {
    return generation === this.generation && key === this.key
  }

  /** Flushes any unsaved edit for the outgoing key even if this controller switches or unmounts. */
  private flushDetached(): void {
    if (!this.timer.pending && !this.dirty) return
    this.timer.cancel()
    this.dirty = false
    const draft = buildDraft(this.key, this.owner, this.snapshot.value)
    if (!draft) return
    const expectedUpdatedAt = this.knownUpdatedAt
    const prior = this.inFlightPromise
    const send = (): void => {
      void this.api.request({ action: 'save', draft, expectedUpdatedAt }).catch(() => undefined)
    }
    if (prior) void prior.catch(() => undefined).finally(send)
    else send()
  }

  private startLoad(): void {
    const loadGeneration = this.generation
    const loadEditVersion = this.editVersion
    const key = this.key
    const loading = this.api
      .request({ action: 'read', key })
      .then((reply) => {
        if (!this.isCurrent(loadGeneration, key)) return
        if (!reply.ok) return
        if (!reply.draft) {
          this.knownUpdatedAt = null
          return
        }
        if (this.editVersion !== loadEditVersion) return
        this.knownUpdatedAt = reply.draft.updatedAt
        const parsed = this.schema.safeParse(reply.draft.value)
        if (parsed.success) {
          this.setSnapshot(parsed.data, 'saved', null)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.loadPromise === loading) this.loadPromise = undefined
      })
    this.loadPromise = loading
  }

  private async persist(flushing: boolean): Promise<void> {
    if (this.inFlightPromise) {
      await this.inFlightPromise
      if (this.dirty) await this.persist(flushing)
      return
    }
    if (!this.dirty) return

    const saveGeneration = this.generation
    const key = this.key
    const run = this.executeSave(saveGeneration, key, flushing).finally(() => {
      if (this.inFlightPromise === run) this.inFlightPromise = undefined
    })
    this.inFlightPromise = run
    await run
  }

  private async executeSave(saveGeneration: number, key: string, flushing: boolean): Promise<void> {
    if (this.loadPromise) {
      await this.loadPromise
      if (!this.isCurrent(saveGeneration, key)) return
    }

    while (this.dirty && this.isCurrent(saveGeneration, key)) {
      const value = this.snapshot.value
      const owner = this.owner
      this.dirty = false
      if (this.snapshot.state !== 'saving') {
        this.setSnapshot(this.snapshot.value, 'saving', null)
      }

      const draft = buildDraft(key, owner, value)
      if (!draft) {
        this.setSnapshot(this.snapshot.value, 'failed', null)
        return
      }

      try {
        const reply = await this.api.request({
          action: 'save',
          draft,
          expectedUpdatedAt: this.knownUpdatedAt
        })
        if (!this.isCurrent(saveGeneration, key)) return
        if (reply.ok) {
          this.knownUpdatedAt = reply.draft.updatedAt
          if (!this.dirty) {
            this.setSnapshot(this.snapshot.value, 'saved', null)
            return
          }
          if (!flushing) {
            if (!this.timer.pending) this.timer.schedule()
            return
          }
          continue
        }
        if (reply.conflict && reply.draft) {
          this.setSnapshot(this.snapshot.value, 'failed', reply.draft)
          return
        }
        this.setSnapshot(this.snapshot.value, 'failed', null)
        return
      } catch {
        if (!this.isCurrent(saveGeneration, key)) return
        this.setSnapshot(this.snapshot.value, 'failed', null)
        return
      }
    }
  }

  private setSnapshot(value: T, state: DraftSaveState, conflict: Draft | null): void {
    if (
      Object.is(this.snapshot.value, value) &&
      this.snapshot.state === state &&
      Object.is(this.snapshot.conflict, conflict)
    ) {
      return
    }
    this.snapshot = { value, state, conflict }
    for (const listener of this.listeners) listener()
  }
}
