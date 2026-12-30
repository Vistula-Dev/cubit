import { stageSuggestionSchema } from './stageSuggestion.ts'
import { z } from 'zod'
import type { ActionReply, ReplyContract } from '../../actionReply.ts'
import {
  externalTaskSchema,
  stageUpdateTimingSchema,
  taskSourceBindingSchema,
  taskSourceListSchema
} from './externalTask.ts'
import { taskEditSchema, taskOptionsSchema, taskUploadFieldSchema } from './metadata.ts'
import {
  linkPreviewSchema,
  publicationOutcomeSchema,
  publicationPreviewSchema,
  taskIdSchema
} from './publication.ts'

const item = { workItemId: z.uuid() }
export const taskSourceRequestSchema = z.discriminatedUnion('action', [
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
  z
    .object({ action: z.literal('suggestStage'), projectId: z.uuid(), taskId: taskIdSchema })
    .strict(),
  z.object({ action: z.literal('link'), preview: linkPreviewSchema }).strict(),
  z.object({ action: z.literal('unlink'), ...item }).strict(),
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('taskOptions'), ...item }).strict(),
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
      action: z.literal('answerStageUpdates'),
      projectId: z.uuid(),
      when: stageUpdateTimingSchema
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
  taskEditSchema,
  z.object({ action: z.literal('retryEdit'), ...item }).strict(),
  z.object({ action: z.literal('discardEdit'), ...item }).strict(),
  z.object({ action: z.literal('retryUpdate'), ...item, entryId: z.uuid() }).strict()
])
/** A request that every task source answers. */
export type TaskSourceRequest = z.infer<typeof taskSourceRequestSchema>

const snapshotFields = {
  account: z.object({ id: z.number(), name: z.string() }).nullable(),
  projects: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      binding: taskSourceBindingSchema.nullable(),
      /** Whether a mapped update waits because the user was not asked yet when to send it. */
      awaitsStageUpdateAnswer: z.boolean()
    })
  ),
  items: z.array(
    z.object({
      id: z.uuid(),
      projectId: z.uuid(),
      name: z.string(),
      description: z.string(),
      archivedAt: z.iso.datetime().optional(),
      task: externalTaskSchema
    })
  ),
  publications: z.array(z.object({ workItemId: z.uuid(), outcome: publicationOutcomeSchema })),
  history: z.array(z.object({ workItemId: z.uuid(), task: externalTaskSchema })),
  localItems: z.array(z.object({ id: z.uuid(), projectId: z.uuid(), name: z.string() })),
  /** Why the last refresh failed, although this request did not. */
  refreshError: z.string().nullable(),
  nextRefreshAt: z.iso.datetime().nullable()
}
export type TaskSourceSnapshot = z.infer<z.ZodObject<typeof snapshotFields>>
export const taskSourceReplies = {
  success: snapshotFields,
  failure: {},
  actions: {
    edit: { fields: z.array(taskUploadFieldSchema) },
    lists: { lists: z.array(taskSourceListSchema) },
    taskOptions: { taskOptions: taskOptionsSchema },
    previewPublish: { publicationPreviews: z.array(publicationPreviewSchema) },
    suggestStage: { suggestion: stageSuggestionSchema },
    previewLink: { linkPreview: linkPreviewSchema }
  }
} satisfies ReplyContract
export type TaskSourceReply<
  Action extends TaskSourceRequest['action'] = TaskSourceRequest['action']
> = ActionReply<typeof taskSourceReplies, Action>

export interface TaskSourceAPI {
  request: <Request extends TaskSourceRequest>(
    request: Request
  ) => Promise<TaskSourceReply<Request['action']>>
  onChanged: (listener: () => void) => () => void
}
