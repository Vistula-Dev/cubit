import { useCallback, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type { Idea, IdeaDiscussionSuggestions } from '../../../shared/ideas'
import { useStageTarget, type StageTarget } from './useStageTarget'

export interface IdeaDiscussionState {
  suggestions: IdeaDiscussionSuggestions | null
  pending: boolean
  error: string | null
  refresh: () => Promise<void>
  stage: StageTarget
}

export function useIdeaDiscussion(
  idea: Idea,
  conversations: Conversation[],
  conversationId: string
): IdeaDiscussionState {
  const [result, setResult] = useState<{
    key: string
    suggestions: IdeaDiscussionSuggestions
  } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stage = useStageTarget(
    'ideas.discoveryTarget',
    conversations.find(({ id }) => id === conversationId)?.target
  )
  const target = stage.target ?? undefined
  const attempted = useRef('')
  const requestId = useRef(0)
  const completed = conversations
    .flatMap((conversation) =>
      conversation.turns.filter((turn) => turn.status === 'completed').map((turn) => turn.id)
    )
    .sort()
    .join(':')
  const active = conversations.some(
    (conversation) => conversation.status === 'starting' || conversation.status === 'active'
  )
  const refresh = useCallback(async (): Promise<void> => {
    if (idea.archived || active) return
    const id = ++requestId.current
    setPending(true)
    setError(null)
    setResult(null)
    try {
      const reply = await window.api.ideas.request({
        action: 'extract',
        ideaId: idea.id,
        conversationId,
        target
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!reply.discussionSuggestions) throw new Error('No discussion suggestions were returned.')
      if (requestId.current === id)
        setResult({ key: completed, suggestions: reply.discussionSuggestions })
    } catch (cause) {
      if (requestId.current === id)
        setError(cause instanceof Error ? cause.message : 'Could not extract discussion.')
    } finally {
      if (requestId.current === id) setPending(false)
    }
  }, [idea.archived, idea.id, active, conversationId, completed, target])
  useEffect(() => {
    if (!completed || active || idea.archived || attempted.current === completed) return
    const timer = setTimeout(() => {
      attempted.current = completed
      void refresh()
    }, 0)
    return () => clearTimeout(timer)
  }, [completed, active, idea.archived, refresh])
  useEffect(
    () => () => {
      requestId.current++
    },
    []
  )
  return {
    suggestions: !active && result?.key === completed ? result.suggestions : null,
    pending,
    error,
    refresh,
    stage
  }
}
