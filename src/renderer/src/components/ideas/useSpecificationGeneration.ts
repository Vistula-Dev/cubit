import { useCallback, useEffect, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import { exceedsIdeaDiscussionLimit } from '../../../../shared/ideas/ideaDiscussionSize'
import type { Idea, SpecificationRevision } from '../../../../shared/ideas/ideas'
import type { SpecificationDraft } from '../../../../shared/ideas/specificationDraft'
import { useStageTarget, type StageTarget } from './useStageTarget'

export interface SpecificationProposal {
  id: string
  /** A kept draft may be unfinished. */
  content: SpecificationDraft
  /** Null for a kept draft, whose discussion is not compared with the current one. */
  discussionKey: string | null
}

interface GenerationSource {
  /** Whether the specification is shown, so that a first draft is worth making. */
  active: boolean
  idea: Idea
  conversations: Conversation[]
  conversationId: string
  revision: SpecificationRevision | undefined
  /** Whether the user has unsaved edits, which a generated draft would replace. */
  edited: boolean
  /** The unfinished draft to start from. */
  initial: SpecificationProposal | null
}

export interface SpecificationGeneration {
  stage: StageTarget
  generated: SpecificationProposal | null
  pending: boolean
  autoDrafting: boolean
  error: string | null
  discussionChanged: boolean
  discussionTooLong: boolean
  generate: () => Promise<void>
  clear: () => void
}

/**
 * Drafts a specification from the discussion on request, and by itself once per state of the
 * discussion while there is no revision or the shown draft is unsaved and unedited.
 */
export function useSpecificationGeneration({
  active,
  idea,
  conversations,
  conversationId,
  revision,
  edited,
  initial
}: GenerationSource): SpecificationGeneration {
  const [generated, setGenerated] = useState(initial)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attemptedKey, setAttemptedKey] = useState('')
  const discussionKey = conversations
    .flatMap(({ turns }) => turns.filter(({ status }) => status === 'completed'))
    .map(({ id }) => id)
    .sort()
    .join(':')
  const discussing = conversations.some(
    ({ status }) => status === 'starting' || status === 'active'
  )
  const stage = useStageTarget(
    'ideas.specificationTarget',
    conversations.find(({ id }) => id === conversationId)?.target
  )
  const target = stage.target ?? undefined
  const discussionTooLong = exceedsIdeaDiscussionLimit(conversations)
  const blocked = edited || pending || idea.archived || discussionTooLong
  const baseRevisionId = revision?.id ?? null
  const generate = useCallback(async (): Promise<void> => {
    if (blocked) return
    setAttemptedKey(discussionKey)
    setPending(true)
    setError(null)
    return await (async () => {
      const reply = await window.api.ideas.request({
        action: 'generateSpecification',
        ideaId: idea.id,
        conversationId,
        baseRevisionId,
        target
      })
      if (reply.ok)
        setGenerated({ id: crypto.randomUUID(), content: reply.generatedContent, discussionKey })
      else setError(reply.error)
    })()
      .catch(() => {
        setError('Specification generation failed.')
      })
      .finally(() => {
        setPending(false)
      })
  }, [blocked, idea.id, conversationId, baseRevisionId, discussionKey, target])
  const wanted = active && !discussing && !!discussionKey && (!revision || !!generated)
  const autoDrafting = wanted && !blocked && attemptedKey !== discussionKey
  useEffect(() => {
    if (!autoDrafting) return
    const timer = setTimeout(() => void generate(), 0)
    return () => clearTimeout(timer)
  }, [autoDrafting, generate])
  return {
    stage,
    generated,
    pending,
    autoDrafting,
    error,
    discussionChanged:
      !!generated && generated.discussionKey !== null && generated.discussionKey !== discussionKey,
    discussionTooLong,
    generate,
    clear: () => {
      setGenerated(null)
      setError(null)
    }
  }
}
