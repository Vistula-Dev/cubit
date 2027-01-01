import type { ConversationAttachment } from '../../../../../shared/conversations.ts'
import type { DraftAttachment } from '../../../../../shared/draftAttachments.ts'
import {
  getAttachmentPolicy,
  attachmentsIssue,
  type AttachmentPolicy
} from '../../../../../shared/attachmentPolicy.ts'
import type { StoredAttachment } from '../../workbench/workbenchStorage.ts'
import type { AttachmentList, ListedAttachment } from './AttachmentList.ts'

/** A listed file with its content, once this window has it. */
export interface QueuedAttachment extends ListedAttachment {
  attachment?: ConversationAttachment
  /** For a thumbnail. */
  file?: File
}

export interface TakenAttachments {
  items: QueuedAttachment[]
  /** Whether no other view sent or removed any of the files first. */
  complete: boolean
}

export interface AttachmentContents {
  read: (ids: string[]) => Promise<StoredAttachment[]>
  write: (records: StoredAttachment[]) => Promise<void>
}

/** Smaller steps would store and announce the draft too often. */
const progressStep = 5

function toFile({ name, mimeType, data }: ConversationAttachment): File {
  const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0))
  return new File([bytes], name, { type: mimeType })
}

/**
 * Reads and stores the files that this window adds to a message, and loads the ones that other
 * windows added. The list says what must happen, so a retry in any window reaches the one that has
 * the original file.
 */
export class AttachmentQueue {
  private readonly list: AttachmentList
  private readonly contents: AttachmentContents
  private readonly listeners = new Set<() => void>()
  private readonly sources = new Map<string, File>()
  private readonly readers = new Map<string, FileReader>()
  private readonly loaded = new Map<string, Pick<QueuedAttachment, 'attachment' | 'file'>>()
  private readonly missing = new Set<string>()
  /** The unfinished reading, storing or loading of each file. */
  private readonly work = new Map<string, Promise<void>>()
  private listed: ListedAttachment[] = []
  private items: QueuedAttachment[] = []
  private unsubscribe: (() => void) | undefined
  private successor: AttachmentQueue | null = null

  constructor(list: AttachmentList, contents: AttachmentContents) {
    this.list = list
    this.contents = contents
  }

  start(): void {
    this.unsubscribe ??= this.list.subscribe(this.follow)
    this.follow()
  }

  /** Gives up the files that are still being read. A file that is being stored still joins its list. */
  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    for (const id of this.readers.keys()) this.abort(id)
  }

  getSnapshot = (): QueuedAttachment[] => this.items

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  add(files: File[], policy: AttachmentPolicy = getAttachmentPolicy()): void {
    const current = this.list.read()
    const issue = attachmentsIssue(
      [...current, ...files.map(({ name, type, size }) => ({ name, mimeType: type, size }))],
      policy
    )
    if (issue) throw new Error(issue)
    if (files.some(({ name, type }) => !name || name.length > 255 || type.length > 100))
      throw new Error('The file name or type is too long.')
    // Files that could not be sent return with their position, which is before any newer file.
    const first = Math.max(Date.now(), ...current.map(({ position }) => position + 1))
    files.forEach((file, index) => {
      const id = crypto.randomUUID()
      this.sources.set(id, file)
      this.list.set(id, {
        name: file.name,
        size: file.size,
        mimeType: file.type,
        status: 'reading',
        progress: 0,
        remainingSeconds: null,
        error: null,
        retryable: true,
        position: first + index
      })
    })
    this.follow()
    void this.list.flush()
  }

  retry(id: string): void {
    if (this.missing.delete(id)) return this.follow()
    const item = this.find(id)
    if (item?.status !== 'failed' || !item.retryable) return
    this.change(id, { status: 'reading', progress: 0, remainingSeconds: null, error: null })
    void this.list.flush()
  }

  async remove(id: string): Promise<void> {
    await this.list.take([id])
  }

  async clear(): Promise<void> {
    await this.list.take(this.list.read().map(({ id }) => id))
  }

  /** Removes the files from every view to send them. */
  async take(items: QueuedAttachment[]): Promise<TakenAttachments> {
    const taken = await this.list.take(items.map(({ id }) => id))
    const won = items.filter(({ id }) => taken.includes(id))
    return { items: won, complete: won.length === items.length }
  }

  /** Puts back files that were taken but not sent. Their contents may have been cleaned up. */
  restore(items: QueuedAttachment[]): void {
    if (this.successor) return this.successor.restore(items)
    for (const { id, attachment, file, ...listed } of items) {
      if (!attachment) continue
      this.loaded.set(id, { attachment, file })
      this.track(id, () =>
        this.store(id, { ...listed, status: 'reading', progress: 99 }, attachment)
      )
    }
  }

  /**
   * Hands over the files of a message whose Conversation exists now, including those that a failed
   * send returns later. Null ends this.
   */
  async moveTo(target: AttachmentQueue | null): Promise<void> {
    this.successor = target
    const ready = this.list.read().filter(({ status }) => status === 'ready')
    if (!target || !ready.length) return
    for (const { id, ...file } of ready) target.list.set(id, file)
    // A cleanup in between must find the files in one of the lists.
    await target.list.flush()
    await this.list.take(ready.map(({ id }) => id))
  }

  /** Resolves once every file that this window works on is stored or has failed. */
  async settled(): Promise<void> {
    while (this.work.size) await Promise.all(this.work.values())
    await this.list.flush()
  }

  /** Does what the list asks for, whichever window changed it. */
  private follow = (): void => {
    const listed = this.list.read()
    const ids = new Set(listed.map(({ id }) => id))
    for (const id of this.readers.keys()) if (!ids.has(id)) this.abort(id)
    for (const held of [this.sources, this.loaded, this.missing])
      for (const id of held.keys()) if (!ids.has(id) && !this.work.has(id)) held.delete(id)
    for (const item of listed) {
      if (this.work.has(item.id)) continue
      const source = this.sources.get(item.id)
      if (item.status === 'reading' && source) this.track(item.id, () => this.read(item, source))
      else if (item.status === 'ready' && !this.loaded.has(item.id) && !this.missing.has(item.id))
        this.track(item.id, () => this.load(item.id))
    }
    this.publish(listed)
  }

  /** Starts after the work is known, because its first change of the list calls back here. */
  private track(id: string, start: () => Promise<void>): void {
    const tracked = Promise.resolve()
      .then(start)
      .finally(() => {
        if (this.work.get(id) === tracked) this.work.delete(id)
        if (this.unsubscribe) this.follow()
      })
    this.work.set(id, tracked)
  }

  private async read({ id, ...file }: ListedAttachment, source: File): Promise<void> {
    const data = await this.readData(id, source)
    if (data === undefined || !this.find(id)) return
    if (data === null)
      return this.change(id, { status: 'failed', error: `Could not read ${file.name}.` })
    const attachment = { name: file.name, mimeType: file.mimeType, data }
    this.loaded.set(id, { attachment, file: source })
    await this.store(id, { ...file, progress: 99 }, attachment)
  }

  /** Resolves with null if the file cannot be read, and with undefined if it is no longer wanted. */
  private readData(id: string, source: File): Promise<string | null | undefined> {
    const reader = new FileReader()
    const started = performance.now()
    let shown = 0
    this.readers.set(id, reader)
    return new Promise<string | null | undefined>((resolve) => {
      reader.onprogress = ({ lengthComputable, loaded, total }) => {
        if (!lengthComputable || !loaded || !total) return
        const progress = Math.min(99, Math.floor((loaded / total) * 100))
        if (progress < shown + progressStep) return
        shown = progress
        const elapsed = (performance.now() - started) / 1000
        const remainingSeconds = Math.ceil((elapsed * (total - loaded)) / loaded)
        this.change(id, { progress, remainingSeconds })
      }
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
      reader.onerror = () => resolve(null)
      reader.onabort = () => resolve(undefined)
      try {
        reader.readAsDataURL(source)
      } catch {
        resolve(null)
      }
    }).finally(() => this.readers.delete(id))
  }

  /** Lists the file before storing its content, or a cleanup in between could delete the content. */
  private async store(
    id: string,
    file: DraftAttachment,
    attachment: ConversationAttachment
  ): Promise<void> {
    this.list.set(id, file)
    await this.list.flush()
    const failed = await this.contents.write([{ id, attachment }]).then(
      () => false,
      () => true
    )
    if (!this.find(id)) return
    if (failed) {
      this.sources.set(id, this.sources.get(id) ?? toFile(attachment))
      this.list.set(id, {
        ...file,
        status: 'failed',
        error: `Could not store ${file.name}. Free disk space, then retry.`,
        retryable: true
      })
    } else
      this.list.set(id, {
        ...file,
        status: 'ready',
        progress: 100,
        remainingSeconds: 0,
        error: null,
        retryable: false
      })
    await this.list.flush()
  }

  private async load(id: string): Promise<void> {
    const [record] = await this.contents.read([id]).catch(() => [])
    if (record) this.loaded.set(id, { ...record, file: toFile(record.attachment) })
    else this.missing.add(id)
  }

  private abort(id: string): void {
    const reader = this.readers.get(id)
    this.readers.delete(id)
    reader?.abort()
  }

  private find(id: string): ListedAttachment | undefined {
    return this.list.read().find((item) => item.id === id)
  }

  /** A file that left the list stays away. */
  private change(id: string, changes: Partial<DraftAttachment>): void {
    const item = this.find(id)
    if (!item) return
    const { id: listedId, ...file } = item
    this.list.set(listedId, { ...file, ...changes })
  }

  private publish(listed: ListedAttachment[]): void {
    const items = listed.map((item): QueuedAttachment => {
      if (this.missing.has(item.id))
        return {
          ...item,
          status: 'failed',
          error: `Could not load ${item.name}. Retry, or attach it again.`,
          retryable: true
        }
      return { ...item, ...this.loaded.get(item.id) }
    })
    const unchanged =
      listed === this.listed &&
      items.every(
        ({ attachment, status }, index) =>
          attachment === this.items[index]?.attachment && status === this.items[index].status
      )
    if (unchanged) return
    this.listed = listed
    this.items = items
    for (const listener of this.listeners) listener()
  }
}
