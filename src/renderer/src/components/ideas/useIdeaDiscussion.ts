import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { Conversation } from '../../../../shared/conversations'
import type {
  ExtractionMode,
  Idea,
  IdeaDiscussionSuggestions
} from '../../../../shared/ideas/ideas'
import { unanalyzedMessageCount } from '../../../../shared/ideas/suggestions'
import { useTabDraft, useTabValue } from '../workbench/tabContext'
import { ideaTabKeys } from './ideaViewProps'
import { useStageTarget, type StageTarget } from './useStageTarget'

export const suggestionDraftEditSchema = z
  .object({
    text: z.string().max(100_000).optional(),
    blocking: z.boolean().optional(),
    answer: z.string().max(100_000).optional()
  })
  .strict()
export type SuggestionDraftEdit = z.infer<typeof suggestionDraftEditSchema>

const savedSuggestionIdSchema = z.string().nullable()
const savedSuggestionEditSchema = suggestionDraftEditSchema.nullable()

export function useSelectedSuggestion(): [string | null, (id: string | null) => void] {
  return useTabValue(ideaTabKeys.selectedSuggestion, savedSuggestionIdSchema, null)
}

export function useSuggestionDraft(
  suggestionId: string | undefined
): [SuggestionDraftEdit | null, (edit: SuggestionDraftEdit | null) => void] {
  return useTabDraft(
    `${ideaTabKeys.suggestionEditPrefix}${suggestionId ?? 'none'}`,
    savedSuggestionEditSchema,
    null
  )
}

export interface IdeaDiscussionState {
  suggestions: IdeaDiscussionSuggestions | null
  unanalyzedCount: number
  active: boolean
  pending: boolean
  error: string | null
  errorDismissed: boolean
  extract: (mode?: ExtractionMode) => Promise<void>
  retry: () => Promise<void>
  cancel: () => Promise<void>
  dismissError: () => void
  stage: StageTarget
}

export function useIdeaDiscussion(
  idea: Idea,
  conversations: Conversation[],
  conversationId: string
): IdeaDiscussionState {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorDismissed, setErrorDismissed] = useState(false)
  const stage = useStageTarget(
    'ideas.discoveryTarget',
    conversations.find(({ id }) => id === conversationId)?.target
  )
  const target = stage.target ?? undefined
  const hydratedIdeaId = useRef<string | null>(null)
  const attempted = useRef('')
  const requestId = useRef(0)
  const lastMode = useRef<ExtractionMode>('incremental')

  const completed = conversations
    .flatMap((conversation) =>
      conversation.turns.filter((turn) => turn.status === 'completed').map((turn) => turn.id)
    )
    .sort()
    .join(':')
  const active = conversations.some(
    (conversation) => conversation.status === 'starting' || conversation.status === 'active'
  )
  const unanalyzedCount = unanalyzedMessageCount(conversations, idea.suggestions)

  const extract = useCallback(
    async (mode: ExtractionMode = 'incremental'): Promise<void> => {
      if (idea.archived || active) return
      lastMode.current = mode
      const id = ++requestId.current
      setPending(true)
      setError(null)
      setErrorDismissed(false)
      return await (async () => {
        const reply = await window.api.ideas.request({
          action: 'extract',
          ideaId: idea.id,
          conversationId,
          target,
          mode
        })
        if (requestId.current !== id) return
        if (!reply.ok) setError(reply.error)
      })()
        .catch(() => {
          if (requestId.current === id) setError('Could not extract discussion.')
        })
        .finally(() => {
          if (requestId.current === id) setPending(false)
        })
    },
    [idea.archived, idea.id, active, conversationId, target]
  )

  const retry = useCallback((): Promise<void> => extract(lastMode.current), [extract])

  const cancel = useCallback(async (): Promise<void> => {
    await window.api.ideas.request({
      action: 'cancelGeneration',
      ideaId: idea.id,
      kind: 'discovery'
    })
  }, [idea.id])

  const dismissError = useCallback((): void => {
    setErrorDismissed(true)
  }, [])

  useEffect(() => {
    if (conversations.length < idea.conversationIds.length) return
    if (hydratedIdeaId.current !== idea.id) {
      hydratedIdeaId.current = idea.id
      attempted.current = idea.suggestions ? completed : ''
    }
    if (!completed || active || idea.archived || attempted.current === completed) return
    if (idea.suggestions && unanalyzedCount === 0) {
      attempted.current = completed
      return
    }
    const timer = setTimeout(() => {
      attempted.current = completed
      void extract('incremental')
    }, 0)
    return () => clearTimeout(timer)
  }, [
    conversations.length,
    idea.conversationIds.length,
    completed,
    active,
    idea.archived,
    idea.id,
    idea.suggestions,
    unanalyzedCount,
    extract
  ])

  useEffect(
    () => () => {
      requestId.current++
    },
    []
  )

  return {
    suggestions: idea.suggestions ?? null,
    unanalyzedCount,
    active,
    pending,
    error,
    errorDismissed,
    extract,
    retry,
    cancel,
    dismissError,
    stage
  }
}
