import { z } from 'zod'
import { ideaText } from './ideaEvidence.ts'
import type { Idea, SpecificationRevision } from './ideas.ts'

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

type Exclusions = Pick<SpecificationRevision, 'exclusions'> | undefined
type ScopeRecords = Pick<Idea, 'questions' | 'findings'>

/** Whether a revision leaves out a record as it is now. */
export function isScopeExcluded(
  revision: Exclusions,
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

/** The exclusions whose record is still what the user left out. */
export function activeExclusions(idea: ScopeRecords, revision: Exclusions): ScopeExclusion[] {
  const decisions = idea.findings.filter(({ status }) => status === 'adopted')
  return (revision?.exclusions ?? []).filter((exclusion) => {
    const records = exclusion.kind === 'decision' ? decisions : idea.questions
    const record = records.find(({ id }) => id === exclusion.recordId)
    return !!record && isScopeExcluded({ exclusions: [exclusion] }, exclusion.kind, record)
  })
}

/** A revision as it is delivered: without the decisions that it leaves out and links to its exclusions. */
export function withoutExcludedScope(
  idea: ScopeRecords,
  revision: SpecificationRevision
): SpecificationRevision {
  const excluded = new Set(activeExclusions(idea, revision).map(({ recordId }) => recordId))
  if (!excluded.size) return revision
  const kept = (ids: string[]): string[] => ids.filter((id) => !excluded.has(id))
  return {
    ...revision,
    content: {
      ...revision.content,
      decisionIds: kept(revision.content.decisionIds),
      requirements: revision.content.requirements.map((requirement) => ({
        ...requirement,
        decisionIds: kept(requirement.decisionIds),
        questionIds: kept(requirement.questionIds)
      }))
    },
    decisions: revision.decisions.filter(({ id }) => !excluded.has(id))
  }
}
