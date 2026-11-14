import { z } from 'zod'
import { publicationPreviewSchema, linkPreviewSchema, taskIdSchema } from './publication.ts'
import { deliveryPreviewSchema, publicationOutcomeSchema } from './publication.ts'
import { clickUpEditSchema, clickUpTaskOptionsSchema } from './metadata.ts'
import {
  externalTaskSchema,
  taskSourceBindingSchema,
  taskSourceListSchema
} from '../../taskSources.ts'

const item = { workItemId: z.uuid() }
export const clickUpRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('previewPublish'),
      projectId: z.uuid(),
      listId: z.string().regex(/^\d+$/),
      workItemIds: z.array(z.uuid()).min(1).max(100),
      parentId: taskIdSchema.nullable().default(null)
    })
    .strict(),
  z
    .object({
      action: z.literal('publish'),
      previews: z.array(publicationPreviewSchema).min(1).max(100)
    })
    .strict(),
  z
    .object({ action: z.literal('reconcilePublication'), ...item, taskId: taskIdSchema.optional() })
    .strict(),
  z
    .object({
      action: z.literal('previewLink'),
      projectId: z.uuid(),
      taskId: taskIdSchema,
      workItemId: z.uuid().optional()
    })
    .strict(),
  z.object({ action: z.literal('link'), preview: linkPreviewSchema }).strict(),
  z.object({ action: z.literal('unlink'), ...item }).strict(),
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('taskOptions'), ...item }).strict(),
  z.object({ action: z.literal('connect'), token: z.string().trim().min(1).max(4096) }).strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
  z
    .object({ action: z.literal('lists'), ids: z.array(z.string().regex(/^\d+$/)).min(1).max(50) })
    .strict(),
  z
    .object({
      action: z.literal('bind'),
      projectId: z.uuid(),
      reviewedLinkedChanges: z.boolean().optional(),
      binding: taskSourceBindingSchema.nullable()
    })
    .strict(),
  z
    .object({
      action: z.literal('refresh'),
      projectId: z.uuid().optional(),
      workItemId: z.uuid().optional()
    })
    .strict(),
  z
    .object({ action: z.literal('resolve'), ...item, resolution: z.enum(['keep', 'archive']) })
    .strict(),
  z.object({ action: z.literal('route'), ...item, projectId: z.uuid() }).strict(),
  clickUpEditSchema,
  z.object({ action: z.literal('retryEdit'), ...item }).strict(),
  z.object({ action: z.literal('discardEdit'), ...item }).strict(),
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
export type ClickUpRequest = z.infer<typeof clickUpRequestSchema>
export const clickUpReplySchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      account: z.object({ id: z.number(), name: z.string() }).nullable(),
      projects: z.array(
        z.object({ id: z.uuid(), name: z.string(), binding: taskSourceBindingSchema.nullable() })
      ),
      items: z.array(
        z.object({
          id: z.uuid(),
          projectId: z.uuid(),
          name: z.string(),
          description: z.string(),
          task: externalTaskSchema
        })
      ),
      lists: z.array(taskSourceListSchema).optional(),
      taskOptions: clickUpTaskOptionsSchema.optional(),
      publicationPreviews: z.array(publicationPreviewSchema).optional(),
      linkPreview: linkPreviewSchema.optional(),
      deliveryPreview: deliveryPreviewSchema.optional(),
      publications: z
        .array(z.object({ workItemId: z.uuid(), outcome: publicationOutcomeSchema }))
        .optional(),
      history: z.array(z.object({ workItemId: z.uuid(), task: externalTaskSchema })).optional(),
      localItems: z
        .array(z.object({ id: z.uuid(), projectId: z.uuid(), name: z.string() }))
        .optional(),
      error: z.string().nullable(),
      nextRefreshAt: z.iso.datetime().nullable()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: z.string().max(500) }).strict()
])
export type ClickUpReply = z.infer<typeof clickUpReplySchema>
export interface ClickUpAPI {
  request: (request: ClickUpRequest) => Promise<ClickUpReply>
  onChanged: (listener: () => void) => () => void
}
