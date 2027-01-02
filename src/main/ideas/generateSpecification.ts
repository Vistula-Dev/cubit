import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import {
  ideaContext,
  ideaPrompt,
  InvalidIdeaResponse,
  validateDiscussionSources,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import {
  specificationContentSchema,
  type SpecificationContent,
  type IdeaSource
} from '../../shared/ideas/ideas.ts'
import { highestSpecificationCounters } from '../../shared/ideas/specificationIds.ts'
import { draftFromEvidence } from './draftFromEvidence.ts'
import {
  generatedContentSchema,
  withheldContentSchema,
  type GeneratedContent
} from './specificationDraft.ts'
import { runDirectPrompt, specificationBudget } from './specificationEvidence.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

const withheldInstructions =
  'Some messages are withheld on purpose. Adopted decisions, answered questions and current requirements without sources stay agreed. Return an empty source list for a requirement that only these support, and never cite a message that does not support it.'

export async function generateSpecification(
  input: IdeaGenerationInput
): Promise<SpecificationContent> {
  const { idea, conversations } = input
  const task = promptTasks.specification
  const instructions =
    "Use the human's requests, corrections, adopted decisions, and answered questions. Do not turn unaccepted agent suggestions or rejected findings into agreed requirements. Do not invent answers to unresolved questions; keep them as open constraints. Every requirement must cite supplied sources. Preserve an existing requirement ID as existingId when updating it and preserve an existing acceptance criterion ID as existingId when updating a criterion of that requirement; use null for new requirements and new criteria."
  const context = ideaContext(input)
  if (!context.messages.length)
    throw new UserFacingError('Discuss your Idea before drafting a specification.')
  const budget = specificationBudget(input)
  const cited = (content: GeneratedContent): IdeaSource[] => [
    ...content.sources,
    ...content.requirements.flatMap(({ sources, acceptanceCriteria }) => [
      ...sources,
      ...acceptanceCriteria.flatMap((criterion) => criterion.sources)
    ])
  ]
  const schema = idea.excludedConversationIds?.length
    ? withheldContentSchema
    : generatedContentSchema
  const direct = await runDirectPrompt(input, schema, {
    prompt: ideaPrompt(
      schema,
      task,
      schema === withheldContentSchema ? `${instructions} ${withheldInstructions}` : instructions,
      context
    ),
    stage: 'Specification drafting',
    budget,
    validate: (content) => {
      try {
        validateDiscussionSources(cited(content), conversations)
      } catch (error) {
        throw new InvalidIdeaResponse(userMessage(error, 'Invalid discussion sources.'))
      }
    }
  })
  const generated =
    'result' in direct
      ? direct.result
      : await draftFromEvidence(input, { task, instructions }, direct.stagedBudget)
  validateDiscussionSources(cited(generated), conversations)
  const existingRequirements = new Map(
    (idea.revisions.at(-1)?.content.requirements ?? []).map((requirement) => [
      requirement.id,
      requirement
    ])
  )
  const adoptedDecisions = new Set(
    idea.findings.filter(({ status }) => status === 'adopted').map(({ id }) => id)
  )
  const existingQuestions = new Set(idea.questions.map(({ id }) => id))
  const usedRequirementIds = new Set<string>()
  const usedCriterionIds = new Set<string>()
  const counters = highestSpecificationCounters(idea)
  const requirements = generated.requirements.map(
    ({ existingId, acceptanceCriteria, ...requirement }) => {
      const matched = existingId ? existingRequirements.get(existingId) : undefined
      if (existingId && (!matched || usedRequirementIds.has(existingId)))
        throw new UserFacingError(
          'The generated specification contains an invalid requirement reference.'
        )
      const id = matched?.id ?? randomUUID()
      const number = matched?.number ?? ++counters.requirement
      usedRequirementIds.add(id)
      const existingCriteria = new Map(
        (matched?.acceptanceCriteria ?? []).map((criterion) => [criterion.id, criterion])
      )
      const criteria = acceptanceCriteria.map(
        ({ existingId: criterionExistingId, ...criterion }) => {
          const matchedCriterion = criterionExistingId
            ? existingCriteria.get(criterionExistingId)
            : undefined
          if (
            criterionExistingId &&
            (!matchedCriterion || usedCriterionIds.has(criterionExistingId))
          )
            throw new UserFacingError(
              'The generated specification contains an invalid acceptance criterion reference.'
            )
          const criterionId = matchedCriterion?.id ?? randomUUID()
          const criterionNumber = matchedCriterion?.number ?? ++counters.criterion
          usedCriterionIds.add(criterionId)
          return { ...criterion, id: criterionId, number: criterionNumber }
        }
      )
      return {
        ...requirement,
        id,
        number,
        acceptanceCriteria: criteria,
        decisionIds: (matched?.decisionIds ?? []).filter((decisionId) =>
          adoptedDecisions.has(decisionId)
        ),
        questionIds: (matched?.questionIds ?? []).filter((questionId) =>
          existingQuestions.has(questionId)
        )
      }
    }
  )
  return specificationContentSchema.parse({
    ...generated,
    requirements,
    decisionIds: [...adoptedDecisions]
  })
}
