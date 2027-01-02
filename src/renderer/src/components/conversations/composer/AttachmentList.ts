import type { DraftAttachment } from '../../../../../shared/draftAttachments.ts'

export interface ListedAttachment extends DraftAttachment {
  id: string
}

/** The files of an unsent message, without their contents. Every view of the message reads it. */
export interface AttachmentList {
  /** Returns the same array until a file changes. */
  read: () => ListedAttachment[]
  subscribe: (listener: () => void) => () => void
  set: (id: string, file: DraftAttachment) => void
  /** Removes files at once, and resolves with the IDs that no other view removed before. */
  take: (ids: string[]) => Promise<string[]>
  /** Resolves once the list is stored, so that a cleanup keeps the contents it refers to. */
  flush: () => Promise<void>
}

export function byPosition(first: ListedAttachment, second: ListedAttachment): number {
  return first.position - second.position || first.id.localeCompare(second.id)
}
