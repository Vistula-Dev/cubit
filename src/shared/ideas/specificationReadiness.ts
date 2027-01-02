import type { SpecificationRevision } from './ideas.ts'
import { isScopeExcluded, type ScopeSubject } from './scopeExclusions.ts'
import {
  specificationChecks,
  type CitedConversation,
  type SpecificationCheckContext
} from './specificationChecks.ts'
import type { SpecificationDraft } from './specificationDraft.ts'
import type { SpecificationRecordId } from './specificationIds.ts'

export interface ReviewCondition {
  kind:
    | 'unsaved'
    | 'newer'
    | 'check'
    | 'warning'
    | 'blocker'
    | 'optional'
    | 'answer'
    | 'decision'
    | 'uncovered'
  message: string
  /** The question or decision that it is about. */
  subjectId?: string
  /** The field of the text that it is about, as in `SpecificationProblem`. */
  field?: string
  comparison?: { saved?: string; current?: string }
  /** The requirements linked to the subject, which may need the same change. */
  requirements?: SpecificationRecordId[]
  /** What to exclude to resolve it. Set once per subject. */
  exclusion?: ScopeSubject
}

export interface SpecificationReadiness {
  conditions: ReviewCondition[]
  blockers: ReviewCondition[]
  ready: boolean
  /** A blocker already recorded as open still prevents review but needs no duplicate save. */
  contextChanged: boolean
}

export interface ReadinessOptions {
  /** The revision on screen, if it may not be the newest. */
  displayedId?: string | null
  unsaved?: boolean
  /** The text on screen, which may be unfinished. Otherwise the saved one is checked. */
  draft?: SpecificationDraft
  /** The discussions that evidence is looked up in. */
  conversations?: readonly CitedConversation[]
}

const informative: ReadonlySet<ReviewCondition['kind']> = new Set(['optional', 'warning'])

/** Lets the user exclude a subject through its last condition, if the revision can record that. */
function offerExclusion(
  conditions: ReviewCondition[],
  subject: ScopeSubject,
  revision: SpecificationRevision | undefined
): ReviewCondition[] {
  const last = conditions.findLast(({ kind }) => !informative.has(kind))
  return revision && last
    ? conditions.map((item) => (item === last ? { ...item, exclusion: subject } : item))
    : conditions
}

/** Everything that still prevents the review of the newest revision, and what is good to know. */
export function specificationReadiness(
  idea: SpecificationCheckContext,
  revision: SpecificationRevision | undefined,
  { displayedId, unsaved = false, draft, conversations = [] }: ReadinessOptions = {}
): SpecificationReadiness {
  const conditions: ReviewCondition[] = []
  const content = draft ?? revision?.content
  const since = revision ? `since revision ${revision.number}` : ''
  if (unsaved) conditions.push({ kind: 'unsaved', message: 'Save unsaved specification edits.' })
  if (revision && displayedId !== undefined && displayedId !== revision.id)
    conditions.push({ kind: 'newer', message: `Load newer revision ${revision.number}.` })
  for (const { level, field, message } of content
    ? specificationChecks(content, idea, conversations)
    : [])
    conditions.push({ kind: level === 'warning' ? 'warning' : 'check', field, message })

  const linkedTo = (key: 'decisionIds' | 'questionIds', id: string): SpecificationRecordId[] =>
    (content?.requirements ?? [])
      .filter((requirement) => requirement[key].includes(id))
      .map(({ id, number }) => ({ id, number }))

  const savedQuestions = new Map(revision?.questions.map((q) => [q.id, q]))
  let newBlocker = false
  for (const question of idea.questions) {
    const { id, text, answer, blocking } = question
    const saved = savedQuestions.get(id)
    savedQuestions.delete(id)
    if (isScopeExcluded(revision, 'question', question)) continue
    const own: ReviewCondition[] = []
    const requirements = linkedTo('questionIds', id)
    if (!answer) {
      if (blocking && (!saved?.blocking || saved.answer)) newBlocker = true
      own.push({
        kind: blocking ? 'blocker' : 'optional',
        subjectId: id,
        requirements,
        message: blocking ? `Answer blocking question “${text}”` : `Optional question “${text}”`
      })
    }
    if (revision && (saved?.answer || null) !== (answer || null))
      own.push({
        kind: 'answer',
        subjectId: id,
        requirements,
        message: `Answer changed ${since} for “${text}”`
      })
    conditions.push(...offerExclusion(own, { kind: 'question', recordId: id }, revision))
  }
  for (const q of savedQuestions.values()) {
    if (q.answer)
      conditions.push({
        kind: 'answer',
        subjectId: q.id,
        requirements: linkedTo('questionIds', q.id),
        message: `Answer removed ${since} for “${q.text}”`,
        comparison: { saved: q.answer }
      })
  }

  const decisions = new Map(revision?.decisions.map((d) => [d.id, d]))
  for (const finding of idea.findings) {
    const { id, text, status } = finding
    if (status !== 'adopted') continue
    const saved = decisions.get(id)
    decisions.delete(id)
    if (isScopeExcluded(revision, 'decision', finding)) continue
    const own: ReviewCondition[] = []
    const requirements = linkedTo('decisionIds', id)
    if (revision && saved?.text !== text)
      own.push({
        kind: 'decision',
        subjectId: id,
        requirements,
        message: `Decision ${saved ? 'edited' : 'added'} ${since} — ${text}`,
        comparison: { saved: saved?.text, current: text }
      })
    // Only the user links a requirement to a decision, so the link confirms the coverage.
    if (!requirements.length)
      own.push({
        kind: 'uncovered',
        subjectId: id,
        message: `No requirement covers decision “${text}”`
      })
    conditions.push(...offerExclusion(own, { kind: 'decision', recordId: id }, revision))
  }
  for (const { id, text } of decisions.values())
    conditions.push({
      kind: 'decision',
      subjectId: id,
      requirements: linkedTo('decisionIds', id),
      message: `Decision withdrawn ${since} — ${text}`,
      comparison: { saved: text }
    })
  const blockers = conditions.filter(({ kind }) => !informative.has(kind))
  return {
    conditions,
    blockers,
    ready: blockers.length === 0,
    contextChanged:
      newBlocker || conditions.some((c) => c.kind === 'answer' || c.kind === 'decision')
  }
}
