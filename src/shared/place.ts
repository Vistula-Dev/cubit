import { z } from 'zod'
import { preferenceSchema } from './settings.ts'

const id = z.uuid()
const inTurn = { conversationId: id, turnId: id }

/** One exact spot in the app that a link can open. */
export const placeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('message'), ...inTurn, messageId: id }).strict(),
  z.object({ kind: z.literal('activity'), ...inTurn, activityId: id }).strict(),
  z.object({ kind: z.literal('request'), ...inTurn, activityId: id }).strict(),
  /** The action that continues the failed or interrupted last Turn of a Conversation. */
  z.object({ kind: z.literal('retry'), conversationId: id }).strict(),
  z.object({ kind: z.literal('check'), workItemId: id, checkId: id }).strict(),
  z.object({ kind: z.literal('finding'), ...inTurn, findingId: id }).strict(),
  z
    .object({
      kind: z.literal('fileLine'),
      projectId: id,
      workItemId: id.nullable(),
      path: z.string().min(1).max(4096),
      line: z.number().int().positive().nullable()
    })
    .strict(),
  z.object({ kind: z.literal('pullRequest'), projectId: id, workItemId: id }).strict(),
  z.object({ kind: z.literal('projectSettings'), projectId: id }).strict(),
  z.object({ kind: z.literal('setting'), key: preferenceSchema.keyof() }).strict(),
  z
    .object({ kind: z.literal('requirement'), ideaId: id, revisionId: id, requirementId: id })
    .strict(),
  z.object({ kind: z.literal('ticket'), ideaId: id, ticketId: id }).strict()
])
export type Place = z.infer<typeof placeSchema>
