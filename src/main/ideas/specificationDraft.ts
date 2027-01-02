import { z } from 'zod'
import { specificationContentSchema, type SpecificationContent } from '../../shared/ideas/ideas.ts'
import {
  ideaCriterionSchema,
  ideaRequirementSchema,
  type IdeaCriterion,
  type IdeaRequirement
} from '../../shared/ideas/ideaEvidence.ts'
import { InvalidIdeaResponse } from './generateIdeaContent.ts'
import { evidenceLabelSchema } from './specificationEvidence.ts'

const generatedCriterionSchema = ideaCriterionSchema.omit({ id: true, number: true }).extend({
  existingId: z.uuid().nullable()
})
export const generatedContentSchema = specificationContentSchema
  .omit({ decisionIds: true })
  .extend({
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
/** For an Idea that leaves discussions out, whose decisions may hold without a supplied message. */
export const withheldContentSchema = generatedContentSchema.extend({
  requirements: z
    .array(
      generatedContentSchema.shape.requirements.element.extend({
        sources: ideaRequirementSchema.shape.sources
      })
    )
    .min(1)
    .max(1000)
})
export const labelSources = z.array(evidenceLabelSchema).max(1000)
const stagedCriterionSchema = generatedCriterionSchema.extend({ sources: labelSources })
export const stagedContentSchema = generatedContentSchema.extend({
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

export type GeneratedContent = z.output<typeof generatedContentSchema>

/** What every request for a draft asks for. */
export interface DraftTask {
  task: string
  instructions: string
}

export const draftingStage = 'Specification drafting'

export type SpecificationNarrative = Pick<
  SpecificationContent,
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
>

export function narrativeOf(content: SpecificationNarrative): SpecificationNarrative {
  const { problem, intendedBehavior, constraints, nonGoals } = content
  return { problem, intendedBehavior, constraints, nonGoals }
}

type RequirementText = Pick<IdeaRequirement, 'id' | 'text'> & {
  acceptanceCriteria: Array<Pick<IdeaCriterion, 'id' | 'text'>>
}

/** A requirement as shown to the provider, with the IDs that it must preserve. */
export function requirementText({
  id,
  text,
  acceptanceCriteria
}: RequirementText): RequirementText {
  return {
    id,
    text,
    acceptanceCriteria: acceptanceCriteria.map((criterion) => ({
      id: criterion.id,
      text: criterion.text
    }))
  }
}

interface CitedLabels {
  sources: string[]
  requirements: Array<{ sources: string[]; acceptanceCriteria: Array<{ sources: string[] }> }>
}

export function requireLabels(response: CitedLabels, allowed: ReadonlySet<string>): void {
  const labels = [
    ...response.sources,
    ...response.requirements.flatMap((requirement) => [
      ...requirement.sources,
      ...requirement.acceptanceCriteria.flatMap(({ sources }) => sources)
    ])
  ]
  if (labels.some((label) => !allowed.has(label)))
    throw new InvalidIdeaResponse(
      'You cited a message label absent from the evidence ledger. Cite only ledger labels.'
    )
}
