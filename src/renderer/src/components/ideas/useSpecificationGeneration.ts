import { useCallback, useEffect, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import { exceedsIdeaDiscussionLimit } from '../../../../shared/ideas/ideaDiscussionSize'
import type { Idea, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { includedDiscussions } from '../../../../shared/ideas/specificationSources'
import type { SpecificationDraft } from '../../../../shared/ideas/specificationDraft'
import { useStageTarget, type StageTarget } from './useStageTarget'

export interface SpecificationProposal {
  id: string
  /** A kept draft may be unfinished. */
  content: SpecificationDraft
  /**
   * Every completed Turn of the Idea when it was drafted, also of excluded discussions. Null for a
   * kept draft, whose discussion is not compared with the current one.
   */
  discussionKey: string | null
  /** The discussions that it was drafted from, which a later selection does not change. */
  sourceConversationIds?: string[]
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
  /** Whether a draft can be requested now, which replaces an unedited one. */
  canGenerate: boolean
  generate: () => Promise<void>
  clear: () => void
}

/** Identifies the completed Turns of some discussions. */
function completedTurnsKey(conversations: Conversation[]): string {
  return conversations
    .flatMap(({ turns }) => turns.filter(({ status }) => status === 'completed'))
    .map(({ id }) => id)
    .sort()
    .join(':')
}

function hasNewTurns(key: string, previousKey: string): boolean {
  return !!key && key.split(':').some((id) => !previousKey.includes(id))
}

/**
 * Drafts a specification from the selected discussions on request, and by itself once for new
 * Turns in them while there is no revision or the shown draft is unsaved and unedited. Changing
 * the selection while the specification is shown drafts nothing, because the user may not be done.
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
  const included = includedDiscussions(idea, conversations)
  const discussionKey = completedTurnsKey(conversations)
  const excludedKey = (idea.excludedConversationIds ?? []).join(':')
  const [knownExcludedKey, setKnownExcludedKey] = useState(excludedKey)
  if (excludedKey !== knownExcludedKey) {
    setKnownExcludedKey(excludedKey)
    if (active) setAttemptedKey(discussionKey)
  }
  const includedKey = completedTurnsKey(included)
  const hasUndraftedTurns = hasNewTurns(includedKey, attemptedKey)
  const discussionChanged =
    !!generated &&
    generated.discussionKey !== null &&
    hasNewTurns(includedKey, generated.discussionKey)
  const discussing = conversations.some(
    ({ status }) => status === 'starting' || status === 'active'
  )
  const stage = useStageTarget(
    'ideas.specificationTarget',
    conversations.find(({ id }) => id === conversationId)?.target
  )
  const target = stage.target ?? undefined
  const discussionTooLong = exceedsIdeaDiscussionLimit(included)
  const blocked = edited || pending || idea.archived || discussionTooLong || !includedKey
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
        setGenerated({
          id: crypto.randomUUID(),
          content: reply.generatedContent,
          discussionKey,
          sourceConversationIds: reply.sourceConversationIds
        })
      else setError(reply.error)
    })()
      .catch(() => {
        setError('Specification generation failed.')
      })
      .finally(() => {
        setPending(false)
      })
  }, [blocked, idea.id, conversationId, baseRevisionId, discussionKey, target])
  const wanted = active && !discussing && (!revision || !!generated)
  const autoDrafting = wanted && !blocked && hasUndraftedTurns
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
    discussionChanged,
    canGenerate: !blocked,
    generate,
    clear: () => {
      setGenerated(null)
      setError(null)
    }
  }
}
