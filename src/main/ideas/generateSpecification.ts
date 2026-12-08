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
import { specificationContentSchema, type SpecificationContent } from '../../shared/ideas.ts'
import { ideaRequirementSchema } from '../../shared/ideaEvidence.ts'
import {
  exceedsIdeaDiscussionLimit,
  ideaDiscussionLimitLabel
} from '../../shared/ideaDiscussionSize.ts'
import {
  extractSpecificationEvidence,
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
const labelSources = z.array(z.string().regex(/^S[1-9]\d*$/)).max(1000)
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

/** Keeps only the state the staged draft needs, so the ledger has room within the budget. */
function stagedState(input: IdeaGenerationInput): object {
  const { idea } = input
  const current = idea.revisions.at(-1)?.content
  return {
    title: idea.title,
    objective: idea.objective,
    findings: idea.findings.filter(({ status }) => status === 'adopted').map(({ text }) => text),
    questions: idea.questions.map(({ text, answer, blocking }) => ({ text, answer, blocking })),
    currentRequirements: current?.requirements.map(({ id, text }) => ({ id, text })) ?? []
  }
}

async function draftFromEvidence(
  input: IdeaGenerationInput,
  task: string,
  instructions: string,
  budget: number
): Promise<z.output<typeof generatedContentSchema>> {
  const evidence = await extractSpecificationEvidence(input, budget)
  const ledger = evidence.entries.filter(
    ({ status }) => status !== 'rejected' && status !== 'proposed'
  )
  const prompt = ideaPrompt(
    stagedContentSchema,
    task,
    `${instructions} Use accepted ledger entries as evidence and describe unresolved entries and conflicts as open constraints. Preserve an existing requirement ID from currentRequirements as existingId when updating it. Cite the source labels from the ledger exactly.`,
    { ...stagedState(input), ledger }
  )
  requireBudget(prompt, budget, 'Specification drafting')
  const allowed = new Set(ledger.flatMap((entry) => entry.sources))
  const staged = await runIdeaPrompt(
    input,
    stagedContentSchema,
    prompt,
    'Specification drafting',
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
    evidence.sources[Number(label.slice(1)) - 1]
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
