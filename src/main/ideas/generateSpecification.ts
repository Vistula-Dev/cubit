import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  ideaContext,
  ideaPrompt,
  runIdeaPrompt,
  validateDiscussionSources,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { specificationContentSchema, type SpecificationContent } from '../../shared/ideas.ts'
import { ideaRequirementSchema } from '../../shared/ideaEvidence.ts'
import { ideaDiscussionBytes, ideaDiscussionMaxBytes } from '../../shared/ideaDiscussionSize.ts'
import {
  extractSpecificationEvidence,
  requireBudget,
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
  if (ideaDiscussionBytes(conversations) > ideaDiscussionMaxBytes)
    throw new Error('The discussion exceeds the 100 KB specification generation limit.')
  const budget = specificationBudget(input)
  const directPrompt = ideaPrompt(generatedContentSchema, task, instructions, context)
  let generated: z.output<typeof generatedContentSchema> | undefined
  if (Buffer.byteLength(directPrompt) <= budget) {
    try {
      generated = await runIdeaPrompt(
        input,
        generatedContentSchema,
        directPrompt,
        'Specification drafting',
        true
      )
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !/context.{0,30}(?:length|limit|window|exceed)|(?:too many|maximum).{0,20}tokens|prompt.{0,20}too long/i.test(
          error.message
        )
      )
        throw error
    }
  }
  if (!generated) {
    const ledger = await extractSpecificationEvidence(input, budget)
    const state = { ...context, messages: undefined }
    const prompt = ideaPrompt(
      stagedContentSchema,
      task,
      `${instructions} Use accepted ledger entries as evidence, exclude rejected and unaccepted proposals, and describe unresolved conflicts as open constraints. Cite the source labels from the ledger exactly.`,
      { ...state, ledger: ledger.entries }
    )
    requireBudget(prompt, budget, 'Specification drafting')
    const staged = await runIdeaPrompt(
      input,
      stagedContentSchema,
      prompt,
      'Specification drafting',
      true
    )
    const allowed = new Set(ledger.entries.flatMap((entry) => entry.sources))
    const source = (label: string): (typeof ledger.sources)[number] => {
      if (!allowed.has(label) || !ledger.sources[Number(label.slice(1)) - 1])
        throw new Error(
          'Specification drafting: The provider cited a message absent from the evidence ledger.'
        )
      return ledger.sources[Number(label.slice(1)) - 1]
    }
    generated = {
      ...staged,
      sources: staged.sources.map(source),
      requirements: staged.requirements.map((requirement) => ({
        ...requirement,
        sources: requirement.sources.map(source)
      }))
    }
  }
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
