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
import { ideaRequirementSchema } from '../../shared/ideas/ideaEvidence.ts'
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

const generatedContentSchema = specificationContentSchema.omit({ decisionIds: true }).extend({
  requirements: z
    .array(
      ideaRequirementSchema.omit({ id: true }).extend({
        existingId: z.uuid().nullable(),
        sources: ideaRequirementSchema.shape.sources.min(1)
      })
    )
    .min(1)
    .max(1000)
})
const labelSources = z.array(evidenceLabelSchema).max(1000)
const stagedContentSchema = generatedContentSchema.extend({
  sources: labelSources,
  requirements: z
    .array(
      ideaRequirementSchema
        .omit({ id: true, sources: true })
        .extend({ existingId: z.uuid().nullable(), sources: labelSources.min(1) })
    )
    .min(1)
    .max(1000)
})

type CurrentSpecificationNarrative = Pick<
  SpecificationContent,
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
>

interface StagedSpecificationState {
  title: string
  objective: string
  findings: string[]
  questions: Pick<Idea['questions'][number], 'text' | 'answer' | 'blocking'>[]
  currentSpecification: CurrentSpecificationNarrative | null
  currentRequirements: Pick<SpecificationContent['requirements'][number], 'id' | 'text'>[]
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

/** Fits the Idea state; every current requirement is kept so its ID can be preserved. */
function stagedState(idea: Idea, availableBytes: number, stage: string): StagedSpecificationState {
  const current = idea.revisions.at(-1)?.content
  const currentRequirements = current?.requirements.map(({ id, text }) => ({ id, text })) ?? []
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
      `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Keep the currentSpecification wording unless the evidence changes it. Preserve an existing requirement ID from currentRequirements as existingId when updating it. Cite the source labels from the ledger exactly.`,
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
      const labels = [...response.sources, ...response.requirements.flatMap((r) => r.sources)]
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
      sources: requirement.sources.map(source)
    }))
  }
}

export async function generateSpecification(
  input: IdeaGenerationInput
): Promise<SpecificationContent> {
  const { idea, conversations } = input
  const task = promptTasks.specification
  const instructions =
    "Use the human's requests, corrections, adopted decisions, and answered questions. Do not turn unaccepted agent suggestions or rejected findings into agreed requirements. Do not invent answers to unresolved questions; keep them as open constraints. Every requirement must cite supplied sources. Preserve an existing requirement ID as existingId when updating it; use null for new requirements."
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
    ...content.requirements.flatMap(({ sources }) => sources)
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
  const existingIds = new Set(idea.revisions.at(-1)?.content.requirements.map(({ id }) => id))
  const usedIds = new Set<string>()
  const requirements = generated.requirements.map(({ existingId, ...requirement }) => {
    if (existingId && (!existingIds.has(existingId) || usedIds.has(existingId)))
      throw new UserFacingError(
        'The generated specification contains an invalid requirement reference.'
      )
    const id = existingId ?? randomUUID()
    usedIds.add(id)
    return { ...requirement, id }
  })
  return specificationContentSchema.parse({
    ...generated,
    requirements,
    decisionIds: idea.findings.filter(({ status }) => status === 'adopted').map(({ id }) => id)
  })
}
