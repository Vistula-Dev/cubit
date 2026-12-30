import type { ConversationAttachment } from '../../../../../shared/conversations.ts'
import {
  getAttachmentPolicy,
  attachmentsIssue,
  type AttachmentPolicy
} from '../../../../../shared/attachmentPolicy.ts'
import type { StoredAttachment } from '../../workbench/workbenchStorage.ts'

export interface QueuedAttachment {
  id: string
  file: File
  status: 'reading' | 'ready' | 'failed'
  progress: number
  remainingSeconds: number | null
  attachment?: ConversationAttachment
  error?: string
}

export class AttachmentQueue {
  private items: QueuedAttachment[] = []

  constructor(attachments: StoredAttachment[] = []) {
    this.items = attachments.map(({ id, attachment }) => ({
      id,
      file: new File(
        [Uint8Array.from(atob(attachment.data), (character) => character.charCodeAt(0))],
        attachment.name,
        { type: attachment.mimeType }
      ),
      attachment,
      status: 'ready',
      progress: 100,
      remainingSeconds: 0
    }))
  }

  private readers = new Map<string, FileReader>()
  private listeners = new Set<() => void>()

  getSnapshot = (): QueuedAttachment[] => this.items

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private publish(items: QueuedAttachment[]): void {
    this.items = items
    this.listeners.forEach((listener) => listener())
  }

  private update(id: string, changes: Partial<QueuedAttachment>): void {
    this.publish(this.items.map((item) => (item.id === id ? { ...item, ...changes } : item)))
  }

  add(files: File[], policy: AttachmentPolicy = getAttachmentPolicy()): void {
    const issue = attachmentsIssue(
      [...this.items.map(({ file }) => file), ...files].map((file) => ({
        name: file.name,
        mimeType: file.type,
        size: file.size
      })),
      policy
    )
    if (issue) throw new Error(issue)
    if (files.some(({ name, type }) => !name || name.length > 255 || type.length > 100))
      throw new Error('The file name or type is too long.')
    const next: QueuedAttachment[] = files.map((file) => ({
      id: crypto.randomUUID(),
      file,
      status: 'reading',
      progress: 0,
      remainingSeconds: null
    }))
    this.publish([...this.items, ...next])
    next.forEach((item) => this.read(item))
  }

  private read(item: QueuedAttachment): void {
    const reader = new FileReader()
    const started = performance.now()
    this.readers.set(item.id, reader)
    this.update(item.id, {
      status: 'reading',
      progress: 0,
      remainingSeconds: null,
      error: undefined
    })
    reader.onprogress = (event) => {
      if (!event.lengthComputable || !event.total) return
      const elapsed = (performance.now() - started) / 1000
      this.update(item.id, {
        progress: Math.min(99, Math.floor((event.loaded / event.total) * 100)),
        remainingSeconds:
          event.loaded > 0
            ? Math.ceil((elapsed * (event.total - event.loaded)) / event.loaded)
            : null
      })
    }
    reader.onload = () => {
      this.readers.delete(item.id)
      this.update(item.id, {
        status: 'ready',
        progress: 100,
        remainingSeconds: 0,
        attachment: {
          name: item.file.name,
          mimeType: item.file.type,
          data: String(reader.result).split(',')[1] ?? ''
        }
      })
    }
    const fail = (): void => {
      this.readers.delete(item.id)
      this.update(item.id, { status: 'failed', error: `Could not read ${item.file.name}.` })
    }
    reader.onerror = fail
    try {
      reader.readAsDataURL(item.file)
    } catch {
      fail()
    }
  }

  retry(id: string): void {
    const item = this.items.find((item) => item.id === id)
    if (item?.status === 'failed') this.read(item)
  }

  remove(id: string): void {
    const reader = this.readers.get(id)
    if (reader) {
      reader.onload = reader.onerror = reader.onprogress = null
      reader.abort()
      this.readers.delete(id)
    }
    this.publish(this.items.filter((item) => item.id !== id))
  }

  /** Puts files before the queued ones, when read from storage or not sent after all. */
  restore(items: QueuedAttachment[]): void {
    this.publish([...items, ...this.items])
  }

  clear(): void {
    this.items.forEach(({ id }) => this.remove(id))
  }
}
