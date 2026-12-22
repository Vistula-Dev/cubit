import { useCallback, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type { ProjectsState } from './useProjects'

type ConversationRequest = Parameters<typeof window.api.conversations.request>[0]
type ConversationReply = Awaited<ReturnType<typeof window.api.conversations.request>>

export interface ConversationsState {
  conversations: Conversation[]
  loaded: boolean
  remember: (conversation: Conversation) => void
  rename: (conversation: Conversation, title: string) => Promise<void>
  remove: (conversation: Conversation) => Promise<void>
}

/** Sends a conversation control request, alerting the user on failure. */
async function requestConversationControl(
  request: ConversationRequest
): Promise<ConversationReply | null> {
  try {
    const reply = await window.api.conversations.request(request)
    if (!reply.ok) window.alert(reply.error)
    return reply
  } catch {
    window.alert('Conversation controls are unavailable.')
    return null
  }
}

/** Lists Conversations again whenever Projects change, without losing newer events. */
export function useConversations({ loaded: ready, projects }: ProjectsState): ConversationsState {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loaded, setLoaded] = useState(false)
  const revision = useRef(0)
  const remember = useCallback((conversation: Conversation): void => {
    revision.current++
    setConversations((current) => [
      conversation,
      ...current.filter(({ id }) => id !== conversation.id)
    ])
  }, [])
  useEffect(() => {
    if (!ready) return
    let active = true
    const requestedRevision = revision.current
    void window.api.conversations
      .request({ action: 'list' })
      .then((reply) => {
        if (!active || !reply.ok) return
        const listed = reply.conversations ?? []
        setConversations((current) =>
          requestedRevision === revision.current
            ? listed
            : [
                ...current,
                ...listed.filter(
                  ({ id }) => !current.some((conversation) => conversation.id === id)
                )
              ]
        )
        setLoaded(true)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [ready, projects])
  useEffect(
    () => window.api.conversations.onEvent(({ conversation }) => remember(conversation)),
    [remember]
  )
  const rename = async (conversation: Conversation, title: string): Promise<void> => {
    if (!title || title === conversation.title) return
    const reply = await requestConversationControl({
      action: 'rename',
      conversationId: conversation.id,
      title
    })
    if (reply?.ok && reply.conversation) remember(reply.conversation)
  }
  const remove = async (conversation: Conversation): Promise<void> => {
    if (!window.confirm(`Delete ${conversation.title}?`)) return
    const reply = await requestConversationControl({
      action: 'delete',
      conversationId: conversation.id
    })
    if (reply?.ok) setConversations((current) => current.filter(({ id }) => id !== conversation.id))
  }
  return { conversations, loaded, remember, rename, remove }
}
