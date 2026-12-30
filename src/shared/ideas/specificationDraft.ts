import { z } from 'zod'
import { ideaCriterionSchema, ideaRequirementSchema } from './ideaEvidence.ts'
import { specificationContentSchema, type Idea } from './ideas.ts'
import { formatCriterionNumber, formatRequirementNumber } from './specificationIds.ts'

// Text fields only ever hold \n, so other line endings would look like an edit.
const draftText = z.string().transform((value) => value.replace(/\r\n?/g, '\n'))

/** A Specification being written: every text and list may still be empty or unfinished. */
export const specificationDraftSchema = specificationContentSchema.extend({
  problem: draftText,
  intendedBehavior: draftText,
  constraints: draftText,
  nonGoals: draftText,
  requirements: z.array(
    ideaRequirementSchema.extend({
      text: draftText,
      acceptanceCriteria: z.array(ideaCriterionSchema.extend({ text: draftText }))
    })
  )
})
export type SpecificationDraft = z.infer<typeof specificationDraftSchema>
export type SpecificationDraftRequirement = SpecificationDraft['requirements'][number]
export type SpecificationDraftCriterion =
  SpecificationDraftRequirement['acceptanceCriteria'][number]
export type SpecificationTextField = 'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'

export const emptySpecificationDraft: SpecificationDraft = {
  problem: '',
  intendedBehavior: '',
  constraints: '',
  nonGoals: '',
  requirements: [],
  decisionIds: [],
  sources: []
}

/** Whether nothing was written yet. Allocated but empty requirements do not count. */
export function specificationDraftIsBlank(draft: SpecificationDraft): boolean {
  const texts = [
    draft.problem,
    draft.intendedBehavior,
    draft.constraints,
    draft.nonGoals,
    ...draft.requirements.flatMap(({ text, acceptanceCriteria }) => [
      text,
      ...acceptanceCriteria.map((criterion) => criterion.text)
    ])
  ]
  const links = [
    draft.sources,
    ...draft.requirements.flatMap((requirement) => [
      requirement.sources,
      requirement.decisionIds,
      requirement.questionIds,
      ...requirement.acceptanceCriteria.map((criterion) => criterion.sources)
    ])
  ]
  return texts.every((text) => !text.trim()) && links.every((list) => !list.length)
}

/** The draft with the decisions its Idea has adopted now, without links to withdrawn records. */
export function withIdeaContext(
  draft: SpecificationDraft,
  idea: Pick<Idea, 'findings' | 'questions'>
): SpecificationDraft {
  const decisionIds = idea.findings.filter(({ status }) => status === 'adopted').map(({ id }) => id)
  return {
    ...draft,
    decisionIds,
    requirements: draft.requirements.map((requirement) => ({
      ...requirement,
      decisionIds: requirement.decisionIds.filter((id) => decisionIds.includes(id)),
      questionIds: requirement.questionIds.filter((id) =>
        idea.questions.some((question) => question.id === id)
      )
    }))
  }
}

/** One reason a draft cannot become a revision. */
export interface SpecificationProblem {
  /** The field to focus: a text field, a record ID, `<requirement ID>:criteria` or `requirements`. */
  field: string
  message: string
}

const fieldLabels: Record<string, string> = {
  problem: 'Problem',
  intendedBehavior: 'Intended behavior',
  constraints: 'Constraints',
  nonGoals: 'Non-goals',
  requirements: 'Requirement',
  sources: 'Evidence',
  decisionIds: 'Decisions'
}

function locate(draft: SpecificationDraft, path: PropertyKey[]): { field: string; label: string } {
  const [key, requirementIndex, list, criterionIndex] = path
  const requirement =
    key === 'requirements' ? draft.requirements[Number(requirementIndex)] : undefined
  if (!requirement) return { field: String(key), label: fieldLabels[String(key)] ?? String(key) }
  const code = formatRequirementNumber(requirement.number)
  if (list !== 'acceptanceCriteria') return { field: requirement.id, label: `Requirement ${code}` }
  const criterion = requirement.acceptanceCriteria[Number(criterionIndex)]
  return criterion
    ? {
        field: criterion.id,
        label: `${code} · Criterion ${formatCriterionNumber(criterion.number)}`
      }
    : { field: `${requirement.id}:criteria`, label: `${code} · Acceptance criterion` }
}

/** Every rule of a saved revision that the draft does not meet yet, in reading order. */
export function specificationProblems(draft: SpecificationDraft): SpecificationProblem[] {
  const issues = specificationContentSchema.safeParse(draft).error?.issues ?? []
  return issues.map((issue) => {
    const { field, label } = locate(draft, issue.path)
    const reason =
      issue.code === 'too_small'
        ? 'is missing'
        : issue.code === 'too_big'
          ? 'is too long'
          : 'is invalid'
    return { field, message: `${label} ${reason}` }
  })
}
