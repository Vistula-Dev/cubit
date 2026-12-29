import { createHash } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  draftKeySchema,
  draftSchema,
  draftSummarySchema,
  type Draft,
  type DraftSummary
} from '../../shared/drafts.ts'
import { errorCode } from '../errorCode.ts'
import { writeFileAtomically } from '../persistence/writeFileAtomically.ts'
import { reportUnexpectedError } from '../UserFacingError.ts'

export type DraftSaveResult =
  { ok: true; draft: Draft } | { ok: false; conflict: true; draft: Draft }

export interface DraftSaveOptions {
  expectedUpdatedAt?: string | null
}

export interface DraftStoreOptions {
  writeFile?: (path: string, text: string) => Promise<void>
}

type DraftChangeListener = (drafts: DraftSummary[]) => void

function toSummary(draft: Draft): DraftSummary {
  const summary: Record<string, unknown> = { ...draft }
  delete summary.value
  return draftSummarySchema.parse(summary)
}

export class DraftStore {
  readonly directory: string
  private readonly writeFile: (path: string, text: string) => Promise<void>
  private readonly queues = new Map<string, Promise<void>>()
  private readonly listeners = new Set<DraftChangeListener>()

  constructor(userDataPath: string, options?: DraftStoreOptions) {
    this.directory = join(userDataPath, 'drafts')
    this.writeFile = options?.writeFile ?? writeFileAtomically
  }

  subscribe(listener: DraftChangeListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async list(): Promise<DraftSummary[]> {
    await this.flush()
    return this.readAllSummaries()
  }

  async read(key: string): Promise<Draft | null> {
    const validKey = draftKeySchema.parse(key)
    await this.queues.get(validKey)
    const draft = await this.readFileDraft(this.pathFor(validKey))
    return draft && draft.key === validKey ? draft : null
  }

  async save(input: Draft, options?: DraftSaveOptions): Promise<DraftSaveResult> {
    const parsed = draftSchema.parse(input)
    let normalized = draftSchema.parse(JSON.parse(JSON.stringify(parsed)))
    return this.enqueue(normalized.key, async () => {
      const path = this.pathFor(normalized.key)
      const existing = await this.readFileDraft(path)
      if (existing && existing.key === normalized.key) {
        const existingMs = Date.parse(existing.updatedAt)
        const incomingMs = Date.parse(normalized.updatedAt)
        const hasExpected = options?.expectedUpdatedAt !== undefined
        const conflict = hasExpected
          ? options.expectedUpdatedAt !== existing.updatedAt
          : incomingMs < existingMs
        if (conflict) {
          return { ok: false, conflict: true, draft: existing }
        }
        if (incomingMs <= existingMs) {
          normalized = { ...normalized, updatedAt: new Date(existingMs + 1).toISOString() }
        }
      }
      await this.writeFile(path, `${JSON.stringify(normalized, null, 2)}\n`)
      await this.emit()
      return { ok: true, draft: normalized }
    })
  }

  async remove(key: string): Promise<void> {
    const validKey = draftKeySchema.parse(key)
    await this.enqueue(validKey, async () => {
      const path = this.pathFor(validKey)
      const existed = (await this.readFileDraft(path)) !== null
      await rm(path, { force: true })
      if (existed) await this.emit()
    })
  }

  async flush(): Promise<void> {
    while (this.queues.size > 0) {
      await Promise.allSettled([...this.queues.values()])
    }
  }

  private enqueue<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const run = previous.then(operation)
    const settled = run.then(
      () => undefined,
      () => undefined
    )
    const tracked = settled.finally(() => {
      if (this.queues.get(key) === tracked) this.queues.delete(key)
    })
    this.queues.set(key, tracked)
    return run
  }

  private async emit(): Promise<void> {
    if (this.listeners.size === 0) return
    const summaries = await this.readAllSummaries()
    for (const listener of this.listeners) {
      try {
        listener(summaries)
      } catch (error) {
        reportUnexpectedError(error)
      }
    }
  }

  private pathFor(key: string): string {
    const hash = createHash('sha256').update(key).digest('hex')
    return join(this.directory, `${hash}.json`)
  }

  private async readAllSummaries(): Promise<DraftSummary[]> {
    let entries: Dirent<string>[]
    try {
      entries = await readdir(this.directory, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return []
      throw error
    }
    const summaries: DraftSummary[] = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      try {
        const draft = await this.readFileDraft(join(this.directory, entry.name))
        if (draft) summaries.push(toSummary(draft))
      } catch {
        // A damaged or unreadable file must not hide the other drafts.
      }
    }
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.key.localeCompare(b.key))
    return summaries
  }

  private async readFileDraft(path: string): Promise<Draft | null> {
    let text: string
    try {
      text = await readFile(path, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return null
    }
    const result = draftSchema.safeParse(parsed)
    return result.success ? result.data : null
  }
}
