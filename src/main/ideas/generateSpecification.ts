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
  type Idea
} from '../../shared/ideas.ts'
import { ideaRequirementSchema } from '../../shared/ideaEvidence.ts'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../shared/ideaDiscussionSize.ts'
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

interface StagedSpecificationState {
  title: string
  objective: string
  findings: string[]
  questions: Pick<Idea['questions'][number], 'text' | 'answer' | 'blocking'>[]
  currentRequirements: Pick<SpecificationContent['requirements'][number], 'id' | 'text'>[]
}

function stagedState(idea: Idea, availableBytes: number): StagedSpecificationState {
  const objective = idea.objective
  const findings = idea.findings
    .filter(({ status }) => status === 'adopted')
    .map(({ text }) => text)
  const questions = idea.questions.map(({ text, answer, blocking }) => ({ text, answer, blocking }))
  const currentRequirements =
    idea.revisions.at(-1)?.content.requirements.map(({ id, text }) => ({ id, text })) ?? []
  const fields = { objective, findings, questions, currentRequirements }
  const emptyFields = { objective: '', findings: [], questions: [], currentRequirements: [] }
  if (
    Buffer.byteLength(JSON.stringify(fields)) - JSON.stringify(emptyFields).length <=
    availableBytes
  )
    return { title: idea.title, ...fields }
  const fieldBudget = Math.floor(availableBytes / 4)
  return {
    title: idea.title,
    objective: fitPromptText(objective, fieldBudget),
    findings: fitPromptItems(findings, fieldBudget),
    questions: fitPromptItems(questions, fieldBudget),
    currentRequirements: fitPromptItems(currentRequirements, fieldBudget)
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
      `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Preserve an existing requirement ID from currentRequirements as existingId when updating it. Cite the source labels from the ledger exactly.`,
      { ...state, ledger }
    )
  const emptyPrompt = buildPrompt(
    {
      title: input.idea.title,
      objective: '',
      findings: [],
      questions: [],
      currentRequirements: []
    },
    []
  )
  requireBudget(emptyPrompt, budget, stage)
  const state = stagedState(input.idea, Math.floor((budget - Buffer.byteLength(emptyPrompt)) / 2))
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
    throw new Error(
      `${stage}: The discussion contains no human decisions to specify yet. Confirm what should be built, then draft again.`
    )
  const prompt = buildPrompt(state, ledger)
  const allowed = new Set(ledger.flatMap((entry) => entry.sources))
  const staged = await runIdeaPrompt(
    input,
    stagedContentSchema,
    prompt,
    stage,
    true,
    (response) => {
      const labels = [...response.sources, ...response.requirements.flatMap((r) => r.sources)]
      if (labels.some((label) => !allowed.has(label)))
        throw new InvalidIdeaResponse(
          'You cited a message label absent from the evidence ledger. Cite only ledger labels.'
        )
    }
  )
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
  const task = 'Draft an Idea specification'
  const instructions =
    "Use the human's requests, corrections, adopted decisions, and answered questions. Do not turn unaccepted agent suggestions or rejected findings into agreed requirements. Do not invent answers to unresolved questions; keep them as open constraints. Every requirement must cite supplied sources. Preserve an existing requirement ID as existingId when updating it; use null for new requirements."
  const context = ideaContext(input)
  if (!context.messages.length)
    throw new Error('Discuss your Idea before drafting a specification.')
  if (exceedsIdeaDiscussionLimit(conversations))
    throw new Error(
      `The discussion exceeds the ${ideaDiscussionLimitLabel} specification generation limit.`
    )
  const budget = specificationBudget(input)
  const generated =
    (await runDirectPrompt(
      input,
      generatedContentSchema,
      ideaPrompt(generatedContentSchema, task, instructions, context),
      budget,
      'Specification drafting'
    )) ?? (await draftFromEvidence(input, task, instructions, budget))
  validateDiscussionSources(
    [...generated.sources, ...generated.requirements.flatMap(({ sources }) => sources)],
    conversations
  )
  const existingIds = new Set(idea.revisions.at(-1)?.content.requirements.map(({ id }) => id))
  const usedIds = new Set<string>()
  const requirements = generated.requirements.map(({ existingId, ...requirement }) => {
    if (existingId && (!existingIds.has(existingId) || usedIds.has(existingId)))
      throw new Error('The generated specification contains an invalid requirement reference.')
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
