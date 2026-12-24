import { useCallback, useEffect, useRef, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import {
  summarizeConversation,
  type Conversation,
  type ConversationSummary
} from '../../../../shared/conversations'
import type { ProjectsState } from '../projects/useProjects'
import { useConversationAction } from './useConversationAction'

export interface ConversationsState {
  conversations: ConversationSummary[]
  loaded: boolean
  error: string | null
  remember: (conversation: Conversation) => void
  rename: (conversation: ConversationSummary, title: string) => Promise<void>
  remove: (conversation: ConversationSummary) => Promise<void>
}

/** Lists Conversations again whenever Projects change, without losing newer events. */
export function useConversations({ loaded: ready, projects }: ProjectsState): ConversationsState {
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const { error, run } = useConversationAction()
  const revision = useRef(0)
  const receive = useCallback((conversation: ConversationSummary): void => {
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
        if (!active) return
        setListError(replyError(reply))
        if (!reply.ok) return
        const listed = reply.conversations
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
      .catch(() => active && setListError('Could not load Conversations.'))
    return () => {
      active = false
    }
  }, [ready, projects])
  useEffect(() => window.api.conversations.onSummary(receive), [receive])
  const remember = (conversation: Conversation): void =>
    receive(summarizeConversation(conversation))
  const rename = async (conversation: ConversationSummary, title: string): Promise<void> => {
    if (!title || title === conversation.title) return
    const reply = await run({
      action: 'rename',
      conversationId: conversation.id,
      title
    })
    if (reply) remember(reply.conversation)
  }
  const remove = async (conversation: ConversationSummary): Promise<void> => {
    if (await run({ action: 'delete', conversationId: conversation.id }))
      setConversations((current) => current.filter(({ id }) => id !== conversation.id))
  }
  return { conversations, loaded, error: listError ?? error, remember, rename, remove }
}
