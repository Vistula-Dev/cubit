import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { errorCode } from '../errorCode.ts'
import { writeFileAtomically } from '../persistence/writeFileAtomically.ts'
import { replaceFile } from './replaceFile.ts'

const fileName = 'session.json'
const defaultDebounceMs = 200
const markerSchema = z.object({
  sessionId: z.uuid(),
  lastWorkItemId: z.uuid().nullable(),
  crashCaptured: z.boolean()
})
type Marker = z.infer<typeof markerSchema>

export interface SessionMarkerOptions {
  debounceMs?: number
  onWriteError?: (error: unknown) => void
}

/** A file that exists while the application runs, so that the next start notices a crash. */
export class SessionMarker {
  private readonly directory: string
  private readonly debounceMs: number
  private readonly onWriteError?: (error: unknown) => void
  private marker: Marker
  private writeChain: Promise<void> = Promise.resolve()
  private debounceTimer?: ReturnType<typeof setTimeout>
  private dirty = false

  constructor(directory: string, sessionId: string, options?: SessionMarkerOptions) {
    this.directory = directory
    this.debounceMs = options?.debounceMs ?? defaultDebounceMs
    this.onWriteError = options?.onWriteError
    this.marker = { sessionId, lastWorkItemId: null, crashCaptured: false }
  }

  get lastWorkItemId(): string | null {
    return this.marker.lastWorkItemId
  }

  get crashCaptured(): boolean {
    return this.marker.crashCaptured
  }

  /** The marker of an earlier session that did not close cleanly. */
  async readPrevious(): Promise<Marker | null> {
    try {
      const text = await readFile(join(this.directory, fileName), 'utf8')
      return markerSchema.parse(JSON.parse(text))
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
  }

  /** Routine marker update: asynchronous and debounced by default, avoiding main-thread sync I/O. */
  update(
    change: Partial<Omit<Marker, 'sessionId'>>,
    options?: { immediate?: boolean }
  ): Promise<void> {
    this.marker = { ...this.marker, ...change }
    this.dirty = true
    if (options?.immediate) return this.flush()
    this.scheduleWrite()
    return Promise.resolve()
  }

  /** Synchronous marker update reserved strictly for fatal crash capture in `uncaughtExceptionMonitor`. */
  updateSync(change: Partial<Omit<Marker, 'sessionId'>>): void {
    this.clearTimer()
    this.dirty = false
    this.marker = { ...this.marker, ...change }
    replaceFile(this.directory, fileName, JSON.stringify(this.marker))
  }

  async flush(): Promise<void> {
    this.clearTimer()
    if (!this.dirty) {
      await this.writeChain
      return
    }
    this.dirty = false
    const content = JSON.stringify(this.marker)
    const write = this.writeChain.then(() =>
      writeFileAtomically(join(this.directory, fileName), content)
    )
    this.writeChain = write.catch(() => undefined)
    await write
  }

  async clear(): Promise<void> {
    this.clearTimer()
    this.dirty = false
    const removal = this.writeChain.then(() => rm(join(this.directory, fileName), { force: true }))
    this.writeChain = removal.catch(() => undefined)
    await removal
  }

  private scheduleWrite(): void {
    this.clearTimer()
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined
      void this.flush().catch((error: unknown) => this.onWriteError?.(error))
    }, this.debounceMs)
    this.debounceTimer.unref()
  }

  private clearTimer(): void {
    if (!this.debounceTimer) return
    clearTimeout(this.debounceTimer)
    this.debounceTimer = undefined
  }
}
