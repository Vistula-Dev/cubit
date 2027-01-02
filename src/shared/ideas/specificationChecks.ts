import { ideaSourceKey } from './ideaEvidence.ts'
import type { Idea, IdeaSource } from './ideas.ts'
import {
  specificationProblems,
  type SpecificationDraft,
  type SpecificationProblem
} from './specificationDraft.ts'
import { formatCriterionNumber, formatRequirementNumber } from './specificationIds.ts'

/** One finding about the text itself. Warnings never block a review. */
export interface SpecificationCheck extends SpecificationProblem {
  level: 'blocker' | 'warning'
}

/** A discussion as far as evidence refers to it. */
export interface CitedConversation {
  id: string
  turns: Array<{ id: string; status: string; messages: Array<{ id: string }> }>
}

export type SpecificationCheckContext = Pick<Idea, 'findings' | 'questions' | 'conversationIds'>

/** Tells whether any cited message is gone. Discussions that are not loaded are given the benefit. */
function unavailableEvidence(
  idea: SpecificationCheckContext,
  conversations: readonly CitedConversation[]
): (sources: IdeaSource[]) => boolean {
  const loaded = new Set(conversations.map(({ id }) => id))
  const messages = new Set(
    conversations.flatMap(({ id: conversationId, turns }) =>
      turns
        .filter(({ status }) => status === 'completed')
        .flatMap((turn) =>
          turn.messages.map(({ id: messageId }) =>
            ideaSourceKey({ conversationId, turnId: turn.id, messageId })
          )
        )
    )
  )
  return (sources) =>
    sources.some(
      (source) =>
        !idea.conversationIds.includes(source.conversationId) ||
        (loaded.has(source.conversationId) && !messages.has(ideaSourceKey(source)))
    )
}

/** Remembers records and tells whether one shares its ID or number with an earlier one. */
function duplicateFinder(): (record: { id: string; number: number }) => boolean {
  const ids = new Set<string>()
  const numbers = new Set<number>()
  return ({ id, number }) => {
    const duplicate = ids.has(id) || numbers.has(number)
    ids.add(id)
    numbers.add(number)
    return duplicate
  }
}

/** Everything that can be found wrong with a text without a provider, also while it is unfinished. */
export function specificationChecks(
  content: SpecificationDraft,
  idea: SpecificationCheckContext,
  conversations: readonly CitedConversation[]
): SpecificationCheck[] {
  const checks: SpecificationCheck[] = specificationProblems(content).map((problem) => ({
    level: 'blocker',
    ...problem
  }))
  const block = (field: string, message: string): void => {
    checks.push({ level: 'blocker', field, message })
  }
  const adopted = new Set(
    idea.findings.filter(({ status }) => status === 'adopted').map(({ id }) => id)
  )
  const questions = new Set(idea.questions.map(({ id }) => id))
  const unavailable = unavailableEvidence(idea, conversations)
  const isDuplicateRequirement = duplicateFinder()
  const isDuplicateCriterion = duplicateFinder()
  const gone = 'cites a message that is no longer available'

  for (const requirement of content.requirements) {
    const { id, acceptanceCriteria, sources } = requirement
    const code = formatRequirementNumber(requirement.number)
    if (isDuplicateRequirement(requirement)) block(id, `Requirement ${code} exists more than once`)
    if (requirement.decisionIds.some((decisionId) => !adopted.has(decisionId)))
      block(id, `${code} links to a decision that is no longer adopted. Saving removes the link`)
    if (requirement.questionIds.some((questionId) => !questions.has(questionId)))
      block(id, `${code} links to a question that no longer exists. Saving removes the link`)
    if (unavailable(sources)) block(id, `${code} ${gone}`)
    for (const criterion of acceptanceCriteria) {
      const label = `${code} · Criterion ${formatCriterionNumber(criterion.number)}`
      if (isDuplicateCriterion(criterion)) block(criterion.id, `${label} exists more than once`)
      if (unavailable(criterion.sources)) block(criterion.id, `${label} ${gone}`)
    }
    const cited = sources.length > 0 || acceptanceCriteria.some((item) => item.sources.length > 0)
    if (requirement.text.trim() && !cited)
      checks.push({ level: 'warning', field: id, message: `${code} has no evidence` })
  }
  if (unavailable(content.sources)) block('sources', `Evidence ${gone}`)
  return checks
}
