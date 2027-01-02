import { useMemo } from 'react'
import { z } from 'zod'
import type { Idea } from '../../../../shared/ideas/ideas'
import {
  awaitingTextSchema,
  type AwaitingText
} from '../../../../shared/ideas/specificationOutline'
import { useDurableDraft, type DurableDraftResult } from '../drafts/useDurableDraft'

const awaitingTextsSchema = z.array(awaitingTextSchema)
const noTexts: AwaitingText[] = []

/**
 * The texts of a Specification draft that fit no section. They are kept apart from its content, so
 * that they outlast the revisions saved from the draft without becoming part of one.
 */
export function useAwaitingTexts(idea: Idea): DurableDraftResult<AwaitingText[]> {
  const owner = useMemo(
    () => ({
      kind: 'specification' as const,
      title: idea.title,
      ideaId: idea.id,
      ...(idea.projectId ? { projectId: idea.projectId } : {})
    }),
    [idea.id, idea.projectId, idea.title]
  )
  return useDurableDraft(
    `idea:${idea.id}:specification:awaiting`,
    awaitingTextsSchema,
    noTexts,
    owner
  )
}
