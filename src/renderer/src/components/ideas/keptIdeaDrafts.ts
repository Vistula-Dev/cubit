import { z } from 'zod'
import {
  breakdownContentSchema,
  ticketProposalSchema
} from '../../../../shared/ideas/ideaDelivery.ts'
import {
  ideaCriterionSchema,
  ideaRequirementSchema
} from '../../../../shared/ideas/ideaEvidence.ts'
import { specificationContentSchema } from '../../../../shared/ideas/ideas.ts'

// A kept draft may be incomplete, so these are looser than the saved records.
const text = z.string()

/** The tab value that holds a Specification draft kept when its tab closed. */
export const keptSpecificationSchema = z.object({
  baseRevisionId: z.string().nullable(),
  content: specificationContentSchema.extend({
    problem: text,
    intendedBehavior: text,
    requirements: z.array(
      ideaRequirementSchema.extend({
        text,
        acceptanceCriteria: z.array(ideaCriterionSchema.extend({ text }))
      })
    )
  })
})
export type KeptSpecification = z.infer<typeof keptSpecificationSchema>

/** The tab value that holds a task breakdown draft kept when its tab closed. */
export const keptBreakdownSchema = z.object({
  baseId: z.string().nullable(),
  content: z.object({
    tickets: z.array(
      ticketProposalSchema.extend({
        title: text,
        objective: text,
        acceptanceCriteria: z.array(text),
        requirementIds: z.array(text)
      })
    ),
    deferrals: z.array(breakdownContentSchema.shape.deferrals.element.extend({ reason: text }))
  })
})
export type KeptBreakdown = z.infer<typeof keptBreakdownSchema>

export function specificationDraftKey(ideaId: string): string {
  return `specification-draft:${ideaId}`
}

export function breakdownDraftKey(ideaId: string): string {
  return `breakdown-draft:${ideaId}`
}
