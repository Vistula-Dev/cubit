import { useEffect, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import { discussionContextOf } from '../../../../shared/ideas/discussionContext'
import type { Idea, IdeaReply } from '../../../../shared/ideas/ideas'
import { unavailableMessage } from '../../utils/useTrackedRequest'

/** What the next draft would be generated from, as counted by the main process. Null until known. */
export function useSpecificationSources(
  idea: Idea,
  conversations: Conversation[]
): IdeaReply<'specificationSources'> | null {
  const [reply, setReply] = useState<IdeaReply<'specificationSources'> | null>(null)
  // What is streamed into a Turn counts only once the Turn has ended.
  const discussed = JSON.stringify(
    conversations.map((conversation) => [
      conversation.id,
      discussionContextOf(conversation).project,
      conversation.turns.map(({ id, status }) => [id, status])
    ])
  )
  useEffect(() => {
    let current = true
    void window.api.ideas
      .request({ action: 'specificationSources', ideaId: idea.id })
      .catch(() => ({ ok: false, error: unavailableMessage }) as const)
      .then((next) => {
        if (current) setReply(next)
      })
    return () => {
      current = false
    }
  }, [idea, discussed])
  return reply
}
