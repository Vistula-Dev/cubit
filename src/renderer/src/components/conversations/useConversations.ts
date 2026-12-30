import { useCallback, useEffect, useRef, useState } from 'react'
import { conversationStore } from '../workbench/entityStores'
import { useEntityList } from '../workbench/useEntityStore'
import { replyError } from '../../../../shared/actionReply'
import {
  summarizeConversation,
  type Conversation,
  type ConversationSummary
} from '../../../../shared/conversations'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useUndo } from '../undo/useUndo'
import type { ProjectsState } from '../projects/useProjects'
import { useConversationAction } from './useConversationAction'

export interface ConversationsState {
  conversations: ConversationSummary[]
  loaded: boolean
  error: string | null
  remember: (conversation: Conversation) => void
  rename: (conversation: ConversationSummary, title: string) => Promise<void>
  remove: (conversation: ConversationSummary) => Promise<void>
  archive: (conversation: ConversationSummary) => Promise<void>
  restore: (conversation: ConversationSummary) => Promise<void>
}

/** Lists Conversations again when the set of Projects changes, without losing newer events. */
export function useConversations({ loaded: ready, projects }: ProjectsState): ConversationsState {
  const conversations = useEntityList(conversationStore)
  const [loaded, setLoaded] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const { error, run } = useConversationAction()
  const perform = useUndo()
  const projectIds = JSON.stringify(projects.map(({ id }) => id).sort())
  const revision = useRef(0)
  const receive = useCallback((conversation: ConversationSummary): void => {
    revision.current++
    const previous = conversationStore.get(conversation.id)
    if (previous && JSON.stringify(previous) === JSON.stringify(conversation)) return
    conversationStore.update((current) => [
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
        conversationStore.update((current) =>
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
  }, [ready, projectIds])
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
      conversationStore.update((current) => current.filter(({ id }) => id !== conversation.id))
  }
  const archive = async ({ id: conversationId }: ConversationSummary): Promise<void> => {
    await perform({
      message: 'Conversation archived',
      run: async () => {
        const reply = await run({ action: 'archive', conversationId })
        if (reply) remember(reply.conversation)
        // `error` already shows why it failed.
        return reply ? null : 'Conversation could not be archived.'
      },
      // The notice shows this failure, so `error` must not repeat it.
      undo: async () => {
        const reply = await window.api.conversations
          .request({ action: 'restore', conversationId })
          .catch(() => ({ ok: false, error: unavailableMessage }) as const)
        if (reply.ok) remember(reply.conversation)
        return replyError(reply)
      }
    })
  }
  const restore = async ({ id: conversationId }: ConversationSummary): Promise<void> => {
    const reply = await run({ action: 'restore', conversationId })
    if (reply) remember(reply.conversation)
  }
  return {
    conversations,
    loaded,
    error: listError ?? error,
    remember,
    rename,
    remove,
    archive,
    restore
  }
}
