import type { AvailableModelTarget } from '../../../../../shared/modelTargets'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import {
  attachmentsIssue,
  getAttachmentPolicy,
  type AttachmentPolicy
} from '../../../../../shared/attachmentPolicy'
import type { ConversationAttachment } from '../../../../../shared/conversations'
import { useTabValue } from '../../workbench/tabContext'
import {
  attachmentValueKey,
  readAttachments,
  writeAttachments
} from '../../workbench/workbenchStorage'
import { AttachmentPersistence, type AttachmentSaveState } from './AttachmentPersistence'
import { AttachmentQueue, type QueuedAttachment } from './AttachmentQueue'

const savedAttachmentsSchema = z.array(z.string())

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
  /** Why the files may not survive a restart. They can still be sent. */
  storageError: string | null
  /** Why the message cannot move to another window yet. */
  transferError: string | undefined
}

interface AttachmentRestore {
  restored: string[]
  unread: string[]
}

function transferIssue(
  loading: boolean,
  items: QueuedAttachment[],
  saveState: AttachmentSaveState
): string | undefined {
  if (loading || saveState === 'saving' || items.some(({ status }) => status !== 'ready'))
    return 'Wait for attachments to finish reading, or remove failed attachments before opening a floating window.'
  if (saveState === 'failed')
    return 'Attachments could not be saved. Remove them before opening a floating window.'
  return undefined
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
  const [saved, setSaved] = useTabValue(attachmentValueKey, savedAttachmentsSchema, [])
  const [queue] = useState(() => new AttachmentQueue())
  const [restore, setRestore] = useState<AttachmentRestore | null>(null)
  const [saveState, setSaveState] = useState<AttachmentSaveState>('saved')
  const initial = useRef(saved)
  const save = useRef(setSaved)
  const persistence = useRef<AttachmentPersistence>(null)
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  useEffect(() => {
    save.current = setSaved
  }, [setSaved])
  useEffect(() => {
    let cancelled = false
    void readAttachments(initial.current)
      .then((records) => {
        if (cancelled) return
        queue.restore(new AttachmentQueue(records).getSnapshot())
        setRestore({ restored: records.map(({ id }) => id), unread: [] })
      })
      .catch(() => {
        if (!cancelled) setRestore({ restored: [], unread: initial.current })
      })
    return () => {
      cancelled = true
    }
  }, [queue])
  useEffect(() => {
    if (!restore) return
    const current = new AttachmentPersistence(queue, {
      ...restore,
      write: writeAttachments,
      saveReferences: (ids) => save.current(ids),
      onState: setSaveState
    })
    persistence.current = current
    current.start()
    return () => current.stop()
  }, [queue, restore])
  useEffect(() => () => queue.clear(), [queue])
  const policy = getAttachmentPolicy(capabilities)
  const issue = attachmentsIssue(
    items.map(({ file }) => ({ name: file.name, mimeType: file.type, size: file.size })),
    policy
  )
  const loading = !restore
  return {
    queue,
    items,
    storageError:
      saveState === 'failed'
        ? 'Could not save attachments. You can still send them, but they will be lost on restart.'
        : restore?.unread.length
          ? 'Could not restore attachments. Reload to retry.'
          : null,
    transferError: transferIssue(loading, items, saveState),
    policy,
    available: !loading && acceptsFiles(policy),
    ready: toAttachments(items),
    pending: loading || !!issue || items.some(({ status }) => status !== 'ready'),
    restore: (restored) => {
      queue.restore(restored)
      // The queue is no longer followed if the composer closed while the message was sent.
      persistence.current?.persist()
    }
  }
}
