import type { AvailableModelTarget } from '../../../../../shared/modelTargets'
import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  attachmentsIssue,
  getAttachmentPolicy,
  type AttachmentPolicy
} from '../../../../../shared/attachmentPolicy'
import { TabContext } from '../../workbench/tabContext'
import { sharedDraft } from '../../workbench/useSharedDraft'
import { AttachmentQueue, type QueuedAttachment } from './AttachmentQueue'
import { attachmentContents, sharedAttachmentQueue } from './sharedAttachments'
import { TabAttachmentList } from './TabAttachmentList'

export interface MessageAttachments {
  queue: AttachmentQueue
  items: QueuedAttachment[]
  policy: AttachmentPolicy
  /** Whether every view of the Conversation shows the files. Those of a new one belong to its view. */
  shared: boolean
  /** Whether the selected model accepts any file. */
  available: boolean
  /** Whether a file still blocks sending. */
  pending: boolean
  /** Why the files may not survive a restart. They can still be sent. */
  storageError: string | null
  /** Why the message cannot move to another window yet. */
  transferError: string | undefined
}

function acceptsFiles(policy: AttachmentPolicy): boolean {
  return (
    !(policy.images === false && policy.fileReferences === false) &&
    policy.maxFiles !== 0 &&
    policy.maxFileBytes !== 0 &&
    policy.maxTotalBytes !== 0
  )
}

const unchanging = (): (() => void) => () => {}

/** Whether the shared files are not known yet, and why they may not survive a restart. */
function useSharedState(conversationId: string | undefined): {
  loading: boolean
  error: string | null
} {
  const draft = conversationId ? sharedDraft({ kind: 'message', id: conversationId }) : null
  const subscribe = draft?.subscribe ?? unchanging
  return {
    loading: useSyncExternalStore(subscribe, () => draft?.getLoadState() === 'loading'),
    error: useSyncExternalStore(subscribe, () =>
      draft?.getLoadState() === 'failed'
        ? 'Could not restore the unsent message. Reload to retry.'
        : draft?.fields().length
          ? draft.error()
          : null
    )
  }
}

/** The files of a message without a Conversation. They move to the Conversation once it exists. */
function useOwnAttachments(shared: AttachmentQueue | null): AttachmentQueue {
  const tab = useContext(TabContext)
  const [queue] = useState(
    () => new AttachmentQueue(new TabAttachmentList(tab), attachmentContents)
  )
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  useEffect(() => {
    queue.start()
    return () => queue.stop()
  }, [queue])
  useEffect(() => {
    void queue.moveTo(shared)
  }, [queue, shared, items])
  return queue
}

/** The files of the message being written. */
export function useMessageAttachments(
  capabilities: AvailableModelTarget['capabilities'] | undefined,
  conversationId: string | undefined
): MessageAttachments {
  const shared = conversationId ? sharedAttachmentQueue(conversationId) : null
  const own = useOwnAttachments(shared)
  const queue = shared ?? own
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot)
  const { loading, error } = useSharedState(conversationId)
  return useMemo(() => {
    const policy = getAttachmentPolicy(capabilities)
    const unfinished = items.some(({ status }) => status !== 'ready')
    const issue = attachmentsIssue(items, policy)
    return {
      queue,
      items,
      policy,
      shared: !!shared,
      available: !loading && acceptsFiles(policy),
      pending: loading || !!issue || unfinished || items.some(({ attachment }) => !attachment),
      storageError: error,
      transferError: unfinished
        ? 'Wait for attachments to finish reading, or remove failed attachments before opening a floating window.'
        : undefined
    }
  }, [queue, items, shared, loading, error, capabilities])
}
