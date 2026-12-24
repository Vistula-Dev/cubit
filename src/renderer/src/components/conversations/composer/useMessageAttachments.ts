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
import { readAttachments, writeAttachments } from '../../workbench/workbenchStorage'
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
  storageError: boolean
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
  const [queue] = useState(() => new AttachmentQueue())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [storageError, setStorageError] = useState(false)
  const initial = useRef(saved)
  const save = useRef(setSaved)
  const revision = useRef(0)
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  useEffect(() => {
    save.current = setSaved
  }, [setSaved])
  useEffect(() => {
    let cancelled = false
    void readAttachments(initial.current)
      .then((records) => {
        if (cancelled) return
        queue.restore(records)
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) setStorageError(true)
      })
    return () => {
      cancelled = true
    }
  }, [queue])
  useEffect(() => {
    if (loading || storageError) return
    let cancelled = false
    let signature = initial.current.join('\0')
    const persist = (): void => {
      const records = queue
        .getSnapshot()
        .flatMap(({ id, attachment }) => (attachment ? [{ id, attachment }] : []))
      const ids = records.map(({ id }) => id)
      const next = ids.join('\0')
      if (next === signature) return
      signature = next
      const version = ++revision.current
      setSaving(true)
      void writeAttachments(records)
        .then(() => {
          if (version !== revision.current) return
          save.current(ids)
          if (!cancelled) setSaving(false)
        })
        .catch(() => {
          if (!cancelled && version === revision.current) setStorageError(true)
        })
    }
    const unsubscribe = queue.subscribe(persist)
    persist()
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [queue, loading, storageError])
  useEffect(() => () => queue.clear(), [queue])
  const policy = getAttachmentPolicy(capabilities)
  const issue = attachmentsIssue(
    items.map(({ file }) => ({ name: file.name, mimeType: file.type, size: file.size })),
    policy
  )
  return {
    queue,
    items,
    storageError,
    policy,
    available: !loading && !storageError && acceptsFiles(policy),
    ready: toAttachments(items),
    pending:
      loading || saving || storageError || !!issue || items.some(({ status }) => status !== 'ready')
  }
}
