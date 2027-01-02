import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

const id = z.uuid()
export const attentionReasonMax = 1000

export const attentionGroupSchema = z.enum(['needsAttention', 'awaitingDecision'])
export type AttentionGroup = z.infer<typeof attentionGroupSchema>

export const attentionSourceSchema = z
  .object({
    conversationId: id.optional(),
    turnId: id.optional(),
    messageId: id.optional(),
    activityId: id.optional(),
    workItemId: id.optional(),
    ideaId: id.optional(),
    checkId: id.optional(),
    revisionId: id.optional()
  })
  .strict()
export type AttentionSource = z.infer<typeof attentionSourceSchema>

export const attentionEntrySchema = z
  .object({
    /** Stable identifier in the form `kind:sourceId`. */
    id: z.string().min(1).max(300),
    kind: z.string().min(1).max(100),
    group: attentionGroupSchema,
    title: z.string().min(1).max(500),
    reason: z.string().min(1).max(attentionReasonMax),
    note: z.string().min(1).max(500).nullable(),
    actionLabel: z.string().min(1).max(200).nullable(),
    projectId: id.nullable(),
    since: z.iso.datetime(),
    source: attentionSourceSchema
  })
  .strict()
  .refine(
    ({ id: entryId, kind }) => entryId.startsWith(`${kind}:`) && entryId.length > kind.length + 1,
    {
      message: 'Attention entry id must have the form kind:sourceId.',
      path: ['id']
    }
  )
export type AttentionEntry = z.infer<typeof attentionEntrySchema>

const attentionState = {
  entries: z.array(attentionEntrySchema),
  incomplete: z.boolean()
}

export const attentionSnapshotSchema = z.object(attentionState).strict()
export type AttentionSnapshot = z.infer<typeof attentionSnapshotSchema>

export const attentionRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }).strict()
])
export type AttentionRequest = z.infer<typeof attentionRequestSchema>

const attentionReplies = {
  success: attentionState,
  failure: attentionState,
  actions: {}
} satisfies ReplyContract

export const attentionReplySchema = replySchemaFor(attentionReplies, { action: 'list' })
export type AttentionReply = ActionReply<typeof attentionReplies, AttentionRequest['action']>

export interface AttentionAPI {
  request: (request: AttentionRequest) => Promise<AttentionReply>
  onChanged: (listener: (event: AttentionSnapshot) => void) => () => void
}
