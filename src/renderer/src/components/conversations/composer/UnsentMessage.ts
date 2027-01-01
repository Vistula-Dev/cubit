import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue.ts'

export interface TakenMessage {
  html: string
  files: QueuedAttachment[]
  /** Whether no other view removed any of the files first. */
  complete: boolean
}

/** Where the text of an unsent message is kept. */
export interface UnsentMessage {
  /** The text without what is still queued. Empty when nothing was written. */
  getHtml: () => string
  /** Keeps what was typed. The text is read once typing settles. */
  queueHtml: (read: () => string) => void
  /** Reads queued text now, before its editor closes. */
  settle: () => void
  clear: () => void
  /** Runs after the text changed in another way than by `queueHtml`, among others. */
  subscribe: (listener: () => void) => () => void
  /** Whether another view may be sending the message. */
  isSending: () => boolean
  /** Removes the message from every view to send it. Null when another view sends it already. */
  take: (files: QueuedAttachment[], queue: AttachmentQueue) => Promise<TakenMessage | null>
  /** Ends what `take` began. A message that was not sent returns before anything newer. */
  finish: (returned: TakenMessage | null, queue: AttachmentQueue) => Promise<void>
}
