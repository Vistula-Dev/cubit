import type { StoredAttachment } from '../../workbench/workbenchStorage.ts'
import type { AttachmentQueue } from './AttachmentQueue.ts'

/** The files that are not stored yet, by ID. */
export interface AttachmentSaveState {
  saving: string[]
  failed: string[]
}

export const attachmentsSaved: AttachmentSaveState = { saving: [], failed: [] }

export interface AttachmentPersistenceOptions {
  /** Ids of the queued attachments that were restored from storage. */
  restored: string[]
  /** References that could not be read, kept so that a reload can retry them. */
  unread: string[]
  write: (records: StoredAttachment[]) => Promise<void>
  saveReferences: (ids: string[]) => void
  onState: (state: AttachmentSaveState) => void
}

/** Stores each queued attachment once, and refers to it only while it is queued and stored. */
export class AttachmentPersistence {
  private readonly queue: AttachmentQueue
  private readonly options: AttachmentPersistenceOptions
  private readonly stored: Set<string>
  private readonly writing = new Set<string>()
  private ready: string[]
  private references: string[]
  private unsubscribe: (() => void) | undefined

  constructor(queue: AttachmentQueue, options: AttachmentPersistenceOptions) {
    this.queue = queue
    this.options = options
    this.stored = new Set(options.restored)
    this.ready = options.restored
    this.references = [...options.unread, ...options.restored]
  }

  start(): void {
    this.unsubscribe = this.queue.subscribe(this.persist)
    this.persist()
  }

  /** Stops following the queue. Writes that already started still save their references. */
  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }

  /** Saves the queue as it is now, also after following it has stopped. */
  persist = (): void => {
    const records = this.records()
    const ids = records.map(({ id }) => id)
    // Reading progress also notifies, and must not retry a failed write.
    if (ids.join() === this.ready.join()) return
    this.ready = ids
    this.updateReferences()
    this.storeMissing(records)
  }

  /** Tries the failed writes again. */
  retry = (): void => this.storeMissing(this.records())

  private records(): StoredAttachment[] {
    return this.queue
      .getSnapshot()
      .flatMap(({ id, attachment }) => (attachment ? [{ id, attachment }] : []))
  }

  private storeMissing(records: StoredAttachment[]): void {
    const unsaved = records.filter(({ id }) => !this.stored.has(id) && !this.writing.has(id))
    if (unsaved.length) void this.store(unsaved)
    this.report()
  }

  private async store(records: StoredAttachment[]): Promise<void> {
    for (const { id } of records) this.writing.add(id)
    try {
      await this.options.write(records)
      for (const { id } of records) this.stored.add(id)
      this.updateReferences()
    } catch {
      // Reported as failed below, and retried on request or when the queue next changes.
    }
    for (const { id } of records) this.writing.delete(id)
    this.report()
  }

  private updateReferences(): void {
    const next = [...this.options.unread, ...this.ready.filter((id) => this.stored.has(id))]
    if (next.join() === this.references.join()) return
    this.references = next
    this.options.saveReferences(next)
  }

  private report(): void {
    const unsaved = this.ready.filter((id) => !this.stored.has(id))
    this.options.onState({
      saving: unsaved.filter((id) => this.writing.has(id)),
      failed: unsaved.filter((id) => !this.writing.has(id))
    })
  }
}
