import type { AvailableModelTarget } from '../../../../../shared/modelTargets'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import {
  attachmentsIssue,
  getAttachmentPolicy,
  type AttachmentPolicy
} from '../../../../../shared/attachmentPolicy'
import {
  conversationAttachmentSchema,
  type ConversationAttachment
} from '../../../../../shared/conversations'
import { useTabValue } from '../../workbench/tabContext'
import { AttachmentQueue, type QueuedAttachment } from './AttachmentQueue'

const savedAttachmentsSchema = z.array(conversationAttachmentSchema)

export interface MessageAttachments {
  queue: AttachmentQueue
  items: QueuedAttachment[]
  policy: AttachmentPolicy
  /** Whether the selected model accepts any file. */
  available: boolean
  /** The files that can be sent. */
  ready: ConversationAttachment[]
  /** Whether a file still blocks sending. */
  pending: boolean
  /** Puts back files that could not be sent. */
  restore: (items: QueuedAttachment[]) => void
}

function toAttachments(items: QueuedAttachment[]): ConversationAttachment[] {
  return items.flatMap(({ attachment }) => (attachment ? [attachment] : []))
}

function acceptsFiles(policy: AttachmentPolicy): boolean {
  return (
    !(policy.images === false && policy.fileReferences === false) &&
    policy.maxFiles !== 0 &&
    policy.maxFileBytes !== 0 &&
    policy.maxTotalBytes !== 0
  )
}

/** The files of the message being written, kept with its tab. */
export function useMessageAttachments(
  capabilities: AvailableModelTarget['capabilities'] | undefined
): MessageAttachments {
  const [saved, setSaved] = useTabValue('message-attachments', savedAttachmentsSchema, [])
  const [queue] = useState(() => new AttachmentQueue(saved))
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  const save = useRef(setSaved)
  useEffect(() => {
    save.current = setSaved
  }, [setSaved])
  useEffect(() => queue.subscribe(() => save.current(toAttachments(queue.getSnapshot()))), [queue])
  useEffect(() => () => queue.clear(), [queue])
  const policy = getAttachmentPolicy(capabilities)
  const issue = attachmentsIssue(
    items.map(({ file }) => ({ name: file.name, mimeType: file.type, size: file.size })),
    policy
  )
  return {
    queue,
    items,
    policy,
    available: acceptsFiles(policy),
    ready: toAttachments(items),
    pending: !!issue || items.some(({ status }) => status !== 'ready'),
    restore: (restored) => {
      queue.restore(restored)
      // The queue no longer saves itself if the composer closed while the message was sent.
      save.current(toAttachments(queue.getSnapshot()))
    }
  }
}
