import { sharedDraft } from '../../workbench/useSharedDraft.ts'
import { readAttachments, writeAttachments } from '../../workbench/workbenchStorage.ts'
import { AttachmentQueue, type AttachmentContents } from './AttachmentQueue.ts'
import { SharedAttachmentList } from './SharedAttachmentList.ts'

export const attachmentContents: AttachmentContents = {
  read: readAttachments,
  write: writeAttachments
}

// Queues outlive their views, so a file is read to its end after its view closes.
const queues = new Map<string, AttachmentQueue>()

/** This window's queue for the files of the unsent message of a Conversation. */
export function sharedAttachmentQueue(conversationId: string): AttachmentQueue {
  let queue = queues.get(conversationId)
  if (!queue) {
    const draft = sharedDraft({ kind: 'message', id: conversationId })
    queue = new AttachmentQueue(new SharedAttachmentList(draft), attachmentContents)
    queues.set(conversationId, queue)
    queue.start()
  }
  return queue
}

/** Resolves once no file depends on this window anymore, so that it can close. */
export async function finishSharedAttachments(): Promise<void> {
  await Promise.all([...queues.values()].map((queue) => queue.settled()))
}
