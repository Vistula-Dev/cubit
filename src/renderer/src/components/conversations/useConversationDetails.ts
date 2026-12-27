import { useEffect, useState } from 'react'
import type { Conversation, ConversationReply } from '../../../../shared/conversations'
import { useTabActive } from '../workbench/tabContext'
import { unavailableMessage } from '../../utils/useTrackedRequest'

type DetailListener = (reply: ConversationReply<'read'>) => void
interface Subscription {
  listeners: Set<DetailListener>
  latest?: ConversationReply<'read'>
  release: () => void
}
const subscriptions = new Map<string, Subscription>()

/** Share a single read and event listener across mounted views of the same Conversation. */
export function watchConversation(conversationId: string, listener: DetailListener): () => void {
  let subscription = subscriptions.get(conversationId)
  if (!subscription) {
    const release = window.api.conversations.subscribe(conversationId)
    const update = (reply: ConversationReply<'read'>): void => {
      entry.latest = reply
      entry.listeners.forEach((receive) => receive(reply))
    }
    const stop = window.api.conversations.onEvent(({ conversation }) => {
      if (conversation.id === conversationId) update({ ok: true, conversation })
    })
    const entry: Subscription = {
      listeners: new Set(),
      release: () => {
        stop()
        release()
      }
    }
    subscriptions.set(conversationId, entry)
    subscription = entry
    void window.api.conversations
      .request({ action: 'read', conversationId })
      .catch(() => ({ ok: false, error: unavailableMessage }) as const)
      .then((reply) => {
        if (!entry.latest) update(reply)
      })
  }
  const active = subscription
  active.listeners.add(listener)
  if (active.latest) listener(active.latest)
  return () => {
    active.listeners.delete(listener)
    if (!active.listeners.size) {
      active.release()
      subscriptions.delete(conversationId)
    }
  }
}

export function useConversationDetails(ids: string[]): Conversation[] {
  const visible = useTabActive()
  const [details, setDetails] = useState<Conversation[]>([])
  const key = ids.join(',')
  const [selection, setSelection] = useState(key)
  if (key !== selection) {
    setSelection(key)
    setDetails([])
  }
  useEffect(() => {
    const selected = visible && key ? key.split(',') : []
    const releases = selected.map((id) =>
      watchConversation(id, (reply) => {
        if (!reply.ok || !reply.conversation) return
        const conversation = reply.conversation
        setDetails((previous) => [...previous.filter((item) => item.id !== id), conversation])
      })
    )
    return () => releases.forEach((release) => release())
  }, [key, visible])
  return ids.flatMap((id) => details.filter((item) => item.id === id))
}
