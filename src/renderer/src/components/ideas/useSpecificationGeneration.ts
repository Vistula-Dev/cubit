import { useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../../../shared/ideas/ideaDiscussionSize'
import type { Idea, SpecificationContent } from '../../../../shared/ideas/ideas'
import { useModelTargets } from '../modelTargets/useModelTargets'
import { useStageTarget, type StageTarget } from './useStageTarget'

interface GenerationSource {
  idea: Idea
  conversations: Conversation[]
  conversationId: string
  /** The revision that the generated draft would change. */
  baseRevisionId: string | null
  /** Receives the draft with the state of the discussion that it was made from. */
  onGenerated: (content: SpecificationContent, discussionKey: string) => void
}

export interface SpecificationGeneration {
  stage: StageTarget
  pending: boolean
  error: string | null
  /** Why no draft can be generated now. */
  unavailable: string | null
  generate: () => Promise<void>
}

/** Names the completed Turns of an Idea, to tell whether its discussion went on. */
export function discussionKeyOf(conversations: Conversation[]): string {
  return conversations
    .flatMap(({ turns }) => turns.filter(({ status }) => status === 'completed'))
    .map(({ id }) => id)
    .sort()
    .join(':')
}

function unavailableReason(
  idea: Idea,
  conversations: Conversation[],
  hasModels: boolean
): string | null {
  if (idea.archived) return 'This Idea is archived. Reopen it to generate a draft.'
  if (!hasModels) return 'No model is available. Connect a provider in Settings.'
  if (conversations.some(({ status }) => status === 'starting' || status === 'active'))
    return 'Wait until the current reply is complete.'
  if (!discussionKeyOf(conversations)) return 'Needs a discussion. Send a message first.'
  if (exceedsIdeaDiscussionLimit(conversations))
    return `This discussion exceeds the ${ideaDiscussionLimitLabel} limit for AI drafts.`
  return null
}

/** Drafts a specification from the discussion, only when the user asks for it. */
export function useSpecificationGeneration({
  idea,
  conversations,
  conversationId,
  baseRevisionId,
  onGenerated
}: GenerationSource): SpecificationGeneration & { clearError: () => void } {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hasModels = useModelTargets().length > 0
  const stage = useStageTarget(
    'ideas.specificationTarget',
    conversations.find(({ id }) => id === conversationId)?.target
  )
  const unavailable = unavailableReason(idea, conversations, hasModels)
  const generate = async (): Promise<void> => {
    if (pending || unavailable) return
    const discussionKey = discussionKeyOf(conversations)
    setPending(true)
    setError(null)
    return await (async () => {
      const reply = await window.api.ideas.request({
        action: 'generateSpecification',
        ideaId: idea.id,
        conversationId,
        baseRevisionId,
        target: stage.target ?? undefined
      })
      if (reply.ok) onGenerated(reply.generatedContent, discussionKey)
      else setError(reply.error)
    })()
      .catch(() => {
        setError('Specification generation failed.')
      })
      .finally(() => {
        setPending(false)
      })
  }
  return { stage, pending, error, unavailable, generate, clearError: () => setError(null) }
}
