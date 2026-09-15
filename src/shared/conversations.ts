import { z } from 'zod'

const id = z.uuid()
const prompt = z.string().trim().min(1).max(100_000)

export const conversationTurnSchema = z
  .object({
    id,
    prompt,
    assistantText: z.string().max(1_000_000),
    status: z.enum(['starting', 'active', 'completed', 'interrupted', 'failed'])
  })
  .strict()
export type ConversationTurn = z.infer<typeof conversationTurnSchema>

export function isConversationTurnActive(turn?: ConversationTurn): boolean {
  return turn?.status === 'starting' || turn?.status === 'active'
}

export const conversationSchema = z
  .object({ id, projectId: id, turns: z.array(conversationTurnSchema).max(10_000) })
  .strict()
export type Conversation = z.infer<typeof conversationSchema>

export const conversationRequestSchema = z.union([
  z.object({ action: z.literal('read'), projectId: id }).strict(),
  z.object({ action: z.literal('send'), projectId: id, prompt }).strict(),
  z.object({ action: z.literal('send'), conversationId: id, prompt }).strict(),
  z.object({ action: z.literal('stop'), conversationId: id }).strict()
])
export type ConversationRequest = z.infer<typeof conversationRequestSchema>

export const conversationReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), conversation: conversationSchema.nullable() }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(300) }).strict()
])
export type ConversationReply = z.infer<typeof conversationReplySchema>

export const conversationEventSchema = z.object({ conversation: conversationSchema }).strict()
export type ConversationEvent = z.infer<typeof conversationEventSchema>

export interface ConversationAPI {
  request: (request: ConversationRequest) => Promise<ConversationReply>
  onEvent: (listener: (event: ConversationEvent) => void) => () => void
}
