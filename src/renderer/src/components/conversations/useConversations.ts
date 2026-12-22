import { useCallback, useEffect, useRef, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type { Conversation } from '../../../../shared/conversations'
import type { ProjectsState } from '../projects/useProjects'
import { useConversationAction } from './useConversationAction'

export interface ConversationsState {
  conversations: Conversation[]
  loaded: boolean
  error: string | null
  remember: (conversation: Conversation) => void
  rename: (conversation: Conversation, title: string) => Promise<void>
  remove: (conversation: Conversation) => Promise<void>
}

/** Lists Conversations again whenever Projects change, without losing newer events. */
export function useConversations({ loaded: ready, projects }: ProjectsState): ConversationsState {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loaded, setLoaded] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const { error, run } = useConversationAction()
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
  useEffect(
    () => window.api.conversations.onEvent(({ conversation }) => remember(conversation)),
    [remember]
  )
  const rename = async (conversation: Conversation, title: string): Promise<void> => {
    if (!title || title === conversation.title) return
    const reply = await run({
      action: 'rename',
      conversationId: conversation.id,
      title
    })
    if (reply?.conversation) remember(reply.conversation)
  }
  const remove = async (conversation: Conversation): Promise<void> => {
    if (await run({ action: 'delete', conversationId: conversation.id }))
      setConversations((current) => current.filter(({ id }) => id !== conversation.id))
  }
  return { conversations, loaded, error: listError ?? error, remember, rename, remove }
}
