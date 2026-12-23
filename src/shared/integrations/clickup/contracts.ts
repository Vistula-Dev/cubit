import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from '../../actionReply.ts'
import {
  taskSourceReplies,
  taskSourceRequestSchema,
  type TaskSourceAPI
} from '../taskSources/contracts.ts'
import { deliveryPreviewSchema } from '../taskSources/publication.ts'

const item = { workItemId: z.uuid() }
const clickUpOnlyRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('connect'), token: z.string().trim().min(1).max(4096) }).strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
  z.object({ action: z.literal('publishDependencies'), projectId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('previewDelivery'),
      ...item,
      status: z.string().min(1).max(200).nullable()
    })
    .strict(),
  z.object({ action: z.literal('publishDelivery'), preview: deliveryPreviewSchema }).strict(),
  z
    .object({
      action: z.literal('resolveScope'),
      ...item,
      detectedAt: z.iso.datetime(),
      resolution: z.enum(['dismiss', 'attachToIdea', 'followUp'])
    })
    .strict()
])
export const clickUpRequestSchema = z.discriminatedUnion('action', [
  ...taskSourceRequestSchema.options,
  ...clickUpOnlyRequestSchema.options
])
type ClickUpOnlyRequest = z.infer<typeof clickUpOnlyRequestSchema>
export type ClickUpRequest = z.infer<typeof clickUpRequestSchema>

const clickUpReplies = {
  ...taskSourceReplies,
  actions: {
    ...taskSourceReplies.actions,
    previewDelivery: { deliveryPreview: deliveryPreviewSchema }
  }
} satisfies ReplyContract
export type ClickUpReply<Action extends ClickUpRequest['action'] = ClickUpRequest['action']> =
  ActionReply<typeof clickUpReplies, Action>
export function clickUpReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof clickUpReplies, Request['action']>> {
  return replySchemaFor(clickUpReplies, request)
}

export interface ClickUpAPI extends TaskSourceAPI {
  request: TaskSourceAPI['request'] &
    (<Request extends ClickUpOnlyRequest>(
      request: Request
    ) => Promise<ClickUpReply<Request['action']>>)
}
