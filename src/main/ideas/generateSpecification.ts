import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  ideaContext,
  ideaPrompt,
  InvalidIdeaResponse,
  runIdeaPrompt,
  validateDiscussionSources,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import {
  specificationContentSchema,
  type SpecificationContent,
  type Idea,
  type IdeaSource
} from '../../shared/ideas/ideas.ts'
import { ideaCriterionSchema, ideaRequirementSchema } from '../../shared/ideas/ideaEvidence.ts'
import { highestSpecificationCounters } from '../../shared/ideas/specificationIds.ts'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../shared/ideas/ideaDiscussionSize.ts'
import {
  evidenceLabelIndex,
  evidenceLabelSchema,
  extractSpecificationEvidence,
  fitPromptItems,
  fitPromptText,
  type SpecificationEvidenceEntry,
  requireBudget,
  runDirectPrompt,
  specificationBudget
} from './specificationEvidence.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

const generatedCriterionSchema = ideaCriterionSchema.omit({ id: true, number: true }).extend({
  existingId: z.uuid().nullable()
})
const generatedContentSchema = specificationContentSchema.omit({ decisionIds: true }).extend({
  requirements: z
    .array(
      ideaRequirementSchema
        .omit({ id: true, number: true, decisionIds: true, questionIds: true })
        .extend({
          existingId: z.uuid().nullable(),
          acceptanceCriteria: z.array(generatedCriterionSchema).min(1).max(100),
          sources: ideaRequirementSchema.shape.sources.min(1)
        })
    )
    .min(1)
    .max(1000)
})
const labelSources = z.array(evidenceLabelSchema).max(1000)
const stagedCriterionSchema = generatedCriterionSchema.extend({ sources: labelSources })
const stagedContentSchema = generatedContentSchema.extend({
  sources: labelSources,
  requirements: z
    .array(
      ideaRequirementSchema
        .omit({ id: true, number: true, sources: true, decisionIds: true, questionIds: true })
        .extend({
          existingId: z.uuid().nullable(),
          acceptanceCriteria: z.array(stagedCriterionSchema).min(1).max(100),
          sources: labelSources.min(1)
        })
    )
    .min(1)
    .max(1000)
})

type CurrentSpecificationNarrative = Pick<
  SpecificationContent,
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
>

interface StagedRequirementSummary {
  id: string
  number: number
  text: string
  acceptanceCriteria: Array<{ id: string; number: number; text: string }>
}

interface StagedSpecificationState {
  title: string
  objective: string
  findings: string[]
  questions: Pick<Idea['questions'][number], 'text' | 'answer' | 'blocking'>[]
  currentSpecification: CurrentSpecificationNarrative | null
  currentRequirements: StagedRequirementSummary[]
}

function emptyStagedState(title: string): StagedSpecificationState {
  return {
    title,
    objective: '',
    findings: [],
    questions: [],
    currentSpecification: null,
    currentRequirements: []
  }
}

/** Fits the Idea state; every current requirement and criterion is kept so its ID can be preserved. */
function stagedState(idea: Idea, availableBytes: number, stage: string): StagedSpecificationState {
  const current = idea.revisions.at(-1)?.content
  const currentRequirements =
    current?.requirements.map(({ id, number, text, acceptanceCriteria }) => ({
      id,
      number,
      text,
      acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
        id: criterion.id,
        number: criterion.number,
        text: criterion.text
      }))
    })) ?? []
  const remaining = availableBytes - Buffer.byteLength(JSON.stringify(currentRequirements))
  if (remaining < 0)
    throw new UserFacingError(
      `${stage}: The current specification has too many requirements to redraft within the model's request size. Select a model with a larger context.`
    )
  const objective = idea.objective
  const findings = idea.findings
    .filter(({ status }) => status === 'adopted')
    .map(({ text }) => text)
  const questions = idea.questions.map(({ text, answer, blocking }) => ({ text, answer, blocking }))
  const narrative: CurrentSpecificationNarrative | null = current
    ? {
        problem: current.problem,
        intendedBehavior: current.intendedBehavior,
        constraints: current.constraints,
        nonGoals: current.nonGoals
      }
    : null
  const state = {
    ...emptyStagedState(idea.title),
    objective,
    findings,
    questions,
    currentSpecification: narrative,
    currentRequirements
  }
  const extra =
    Buffer.byteLength(JSON.stringify(state)) -
    Buffer.byteLength(JSON.stringify({ ...emptyStagedState(idea.title), currentRequirements }))
  if (extra <= remaining) return state
  const fieldBudget = Math.floor(remaining / 4)
  const fit = (text: string): string => fitPromptText(text, Math.floor(fieldBudget / 4))
  return {
    ...state,
    objective: fitPromptText(objective, fieldBudget),
    findings: fitPromptItems(findings, fieldBudget),
    questions: fitPromptItems(questions, fieldBudget),
    currentSpecification: narrative && {
      problem: fit(narrative.problem),
      intendedBehavior: fit(narrative.intendedBehavior),
      constraints: fit(narrative.constraints),
      nonGoals: fit(narrative.nonGoals)
    }
  }
}

async function draftFromEvidence(
  input: IdeaGenerationInput,
  task: string,
  instructions: string,
  budget: number
): Promise<z.output<typeof generatedContentSchema>> {
  const stage = 'Specification drafting'
  const buildPrompt = (
    state: StagedSpecificationState,
    ledger: SpecificationEvidenceEntry[]
  ): string =>
    ideaPrompt(
      stagedContentSchema,
      task,
      `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Keep the currentSpecification wording unless the evidence changes it. Preserve an existing requirement ID and its existing criterion IDs from currentRequirements as existingId when updating them. Cite the source labels from the ledger exactly.`,
      { ...state, ledger }
    )
  const emptyPrompt = buildPrompt(emptyStagedState(input.idea.title), [])
  requireBudget(emptyPrompt, budget, stage)
  const state = stagedState(
    input.idea,
    Math.floor((budget - Buffer.byteLength(emptyPrompt)) / 2),
    stage
  )
  const evidence = await extractSpecificationEvidence(input, budget)
  const ledgerBudget = budget - Buffer.byteLength(buildPrompt(state, []))
  const unresolved = fitPromptItems(
    evidence.entries.filter(({ status }) => status === 'unresolved'),
    Math.floor(ledgerBudget / 3)
  )
  const accepted = fitPromptItems(
    evidence.entries.filter(({ status }) => status === 'accepted'),
    budget - Buffer.byteLength(buildPrompt(state, unresolved)) - Number(unresolved.length > 0)
  )
  const ledger = [...accepted, ...unresolved]
  if (!ledger.length)
    throw new UserFacingError(
      `${stage}: The discussion contains no human decisions to specify yet. Confirm what should be built, then draft again.`
    )
  const prompt = buildPrompt(state, ledger)
  const allowed = new Set(ledger.flatMap((entry) => entry.sources))
  const staged = await runIdeaPrompt(input, stagedContentSchema, {
    prompt,
    stage,
    final: true,
    validate: (response) => {
      const labels = [
        ...response.sources,
        ...response.requirements.flatMap((r) => [
          ...r.sources,
          ...r.acceptanceCriteria.flatMap((c) => c.sources)
        ])
      ]
      if (labels.some((label) => !allowed.has(label)))
        throw new InvalidIdeaResponse(
          'You cited a message label absent from the evidence ledger. Cite only ledger labels.'
        )
    }
  })
  const source = (label: string): (typeof evidence.sources)[number] =>
    evidence.sources[evidenceLabelIndex(label)]
  return {
    ...staged,
    sources: staged.sources.map(source),
    requirements: staged.requirements.map((requirement) => ({
      ...requirement,
      sources: requirement.sources.map(source),
      acceptanceCriteria: requirement.acceptanceCriteria.map((criterion) => ({
        ...criterion,
        sources: criterion.sources.map(source)
      }))
    }))
  }
}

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
  if (exceedsIdeaDiscussionLimit(conversations))
    throw new UserFacingError(
      `The discussion exceeds the ${ideaDiscussionLimitLabel} specification generation limit.`
    )
  const budget = specificationBudget(input)
  const cited = (content: z.output<typeof generatedContentSchema>): IdeaSource[] => [
    ...content.sources,
    ...content.requirements.flatMap(({ sources, acceptanceCriteria }) => [
      ...sources,
      ...acceptanceCriteria.flatMap((criterion) => criterion.sources)
    ])
  ]
  const direct = await runDirectPrompt(input, generatedContentSchema, {
    prompt: ideaPrompt(generatedContentSchema, task, instructions, context),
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
      : await draftFromEvidence(input, task, instructions, direct.stagedBudget)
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
