import { z } from 'zod'

const id = z.uuid()
const recordNumber = z.number().int().positive()
export const ideaObjectiveMaxLength = 100_000
export const ideaText = z.string().trim().min(1).max(ideaObjectiveMaxLength)
export const ideaSourceSchema = z.object({ conversationId: id, turnId: id, messageId: id }).strict()
export function ideaSourceKey(source: z.infer<typeof ideaSourceSchema>): string {
  return `${source.conversationId}/${source.turnId}/${source.messageId}`
}
export const ideaCriterionSchema = z
  .object({
    id,
    number: recordNumber,
    text: ideaText,
    sources: z.array(ideaSourceSchema).max(1000)
  })
  .strict()
export type IdeaCriterion = z.infer<typeof ideaCriterionSchema>
export const ideaRequirementSchema = z
  .object({
    id,
    number: recordNumber,
    text: ideaText,
    acceptanceCriteria: z.array(ideaCriterionSchema).min(1).max(100),
    sources: z.array(ideaSourceSchema).max(1000),
    decisionIds: z.array(id).max(1000),
    questionIds: z.array(id).max(1000)
  })
  .strict()
export type IdeaRequirement = z.infer<typeof ideaRequirementSchema>
