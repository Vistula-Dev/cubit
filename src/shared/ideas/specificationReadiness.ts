import type { Idea, SpecificationRevision } from './ideas.ts'

export interface ReviewCondition {
  kind: 'unsaved' | 'newer' | 'blocker' | 'optional' | 'answer' | 'decision' | 'unlinked'
  message: string
  subjectId?: string
  comparison?: { saved?: string; current?: string }
}

export interface SpecificationReadiness {
  conditions: ReviewCondition[]
  blockers: ReviewCondition[]
  ready: boolean
  /** A blocker already recorded as open still prevents review but needs no duplicate save. */
  contextChanged: boolean
}

type Context = Pick<Idea, 'questions' | 'findings'>

export function openQuestionCondition({
  id,
  text,
  blocking
}: Pick<Idea['questions'][number], 'id' | 'text' | 'blocking'>): ReviewCondition {
  return {
    kind: blocking ? 'blocker' : 'optional',
    subjectId: id,
    message: blocking ? `Answer blocking question “${text}”` : `Optional question “${text}”`
  }
}

export function specificationReadiness(
  idea: Context,
  revision: SpecificationRevision,
  displayedId: string | null = revision.id,
  unsaved = false
): SpecificationReadiness {
  const conditions: ReviewCondition[] = []
  const since = `since revision ${revision.number}`
  if (unsaved) conditions.push({ kind: 'unsaved', message: 'Save unsaved specification edits.' })
  if (displayedId !== revision.id)
    conditions.push({ kind: 'newer', message: `Load newer revision ${revision.number}.` })

  const savedQuestions = new Map(revision.questions.map((q) => [q.id, q]))
  let newBlocker = false
  for (const question of idea.questions) {
    const { id, text, answer, blocking } = question
    const saved = savedQuestions.get(id)
    savedQuestions.delete(id)
    if (!answer) {
      if (blocking && (!saved?.blocking || saved.answer)) newBlocker = true
      conditions.push(openQuestionCondition(question))
    }
    if ((saved?.answer || null) !== (answer || null))
      conditions.push({
        kind: 'answer',
        subjectId: id,
        message: `Answer changed ${since} for “${text}”`
      })
  }
  for (const q of savedQuestions.values()) {
    if (q.answer)
      conditions.push({
        kind: 'answer',
        subjectId: q.id,
        message: `Answer removed ${since} for “${q.text}”`,
        comparison: { saved: q.answer }
      })
  }

  const decisions = new Map(revision.decisions.map((d) => [d.id, d]))
  const links = new Set(revision.content.decisionIds)
  for (const { id, text, status } of idea.findings) {
    if (status !== 'adopted') continue
    const saved = decisions.get(id)
    decisions.delete(id)
    if (saved?.text !== text)
      conditions.push({
        kind: 'decision',
        subjectId: id,
        message: `Decision ${saved ? 'edited' : 'added'} ${since} — ${text}`,
        comparison: { saved: saved?.text, current: text }
      })
    if (!links.has(id))
      conditions.push({
        kind: 'unlinked',
        subjectId: id,
        message: `Save a draft to link decision “${text}”`
      })
  }
  for (const { id, text } of decisions.values())
    conditions.push({
      kind: 'decision',
      subjectId: id,
      message: `Decision withdrawn ${since} — ${text}`,
      comparison: { saved: text }
    })
  const blockers = conditions.filter((c) => c.kind !== 'optional')
  return {
    conditions,
    blockers,
    ready: blockers.length === 0,
    contextChanged:
      newBlocker || conditions.some((c) => c.kind === 'answer' || c.kind === 'decision')
  }
}
