import { z } from 'zod'

const id = z.uuid()
export const ideaText = z.string().trim().min(1).max(100_000)
export const ideaSourceSchema = z.object({ conversationId: id, turnId: id, messageId: id }).strict()
export const ideaRequirementSchema = z
  .object({
    id,
    text: ideaText,
    acceptanceCriteria: z.array(ideaText).min(1).max(100),
    sources: z.array(ideaSourceSchema).max(1000)
  })
  .strict()
