import { z } from 'zod'
import { ideaText } from './ideaEvidence.ts'
import type { SpecificationRevision } from './ideas.ts'

/** What a user can leave out of one revision instead of resolving it. */
export const scopeSubjectSchema = z
  .object({ kind: z.enum(['decision', 'question']), recordId: z.uuid() })
  .strict()
export type ScopeSubject = z.infer<typeof scopeSubjectSchema>

export const scopeExclusionSchema = scopeSubjectSchema
  .extend({
    /** The record as it was excluded. Once it changes, the exclusion no longer applies. */
    text: ideaText,
    answer: z.string().max(100_000).nullable(),
    reason: ideaText,
    createdAt: z.iso.datetime()
  })
  .strict()
export type ScopeExclusion = z.infer<typeof scopeExclusionSchema>

export function isSameSubject(a: ScopeSubject, b: ScopeSubject): boolean {
  return a.kind === b.kind && a.recordId === b.recordId
}

/** Whether a revision leaves out a record as it is now. */
export function isScopeExcluded(
  revision: Pick<SpecificationRevision, 'exclusions'> | undefined,
  kind: ScopeSubject['kind'],
  record: { id: string; text: string; answer?: string | null }
): boolean {
  return !!revision?.exclusions?.some(
    (exclusion) =>
      isSameSubject(exclusion, { kind, recordId: record.id }) &&
      exclusion.text === record.text &&
      exclusion.answer === (record.answer || null)
  )
}

/** A revision as it is delivered: tickets cannot refer to the decisions that it leaves out. */
export function withoutExcludedScope(revision: SpecificationRevision): SpecificationRevision {
  const excluded = new Set(
    revision.exclusions?.filter(({ kind }) => kind === 'decision').map(({ recordId }) => recordId)
  )
  if (!excluded.size) return revision
  return {
    ...revision,
    content: {
      ...revision.content,
      decisionIds: revision.content.decisionIds.filter((id) => !excluded.has(id))
    },
    decisions: revision.decisions.filter(({ id }) => !excluded.has(id))
  }
}
