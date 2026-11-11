import { z } from 'zod'

export const taskIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]+$/)
  .max(200)
export const publicationPreviewSchema = z
  .object({
    workItemId: z.uuid(),
    projectId: z.uuid(),
    accountId: z.number().int().positive(),
    listId: z.string().regex(/^\d+$/),
    listName: z.string(),
    parentId: taskIdSchema.nullable(),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(100_000),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    marker: z.string().max(200)
  })
  .strict()
export type PublicationPreview = z.infer<typeof publicationPreviewSchema>
export const publicationOutcomeSchema = z
  .object({
    operationId: z.uuid(),
    preview: publicationPreviewSchema,
    state: z.enum(['uncertain', 'published']),
    taskId: taskIdSchema.nullable(),
    error: z.string().max(500).nullable()
  })
  .strict()
export type PublicationOutcome = z.infer<typeof publicationOutcomeSchema>

export const linkPreviewSchema = z
  .object({
    projectId: z.uuid(),
    workItemId: z.uuid().nullable(),
    accountId: z.number().int().positive(),
    taskId: taskIdSchema,
    listId: z.string(),
    listName: z.string(),
    name: z.string().min(1).max(200),
    description: z.string().max(100_000),
    status: z.string(),
    priority: z.string().nullable(),
    assignees: z.array(z.object({ id: z.number(), name: z.string() })),
    labels: z.array(z.string()).optional()
  })
  .strict()
export type LinkPreview = z.infer<typeof linkPreviewSchema>

export const deliveryPreviewSchema = z
  .object({
    workItemId: z.uuid(),
    taskId: taskIdSchema,
    accountId: z.number().int().positive(),
    text: z.string().min(1).max(20_000),
    marker: z.string().max(200),
    status: z.string().min(1).max(200).nullable()
  })
  .strict()
export type DeliveryPreview = z.infer<typeof deliveryPreviewSchema>
export const deliveryOutcomeSchema = z
  .object({
    preview: deliveryPreviewSchema,
    state: z.enum(['uncertain', 'posted']),
    error: z.string().max(500).nullable()
  })
  .strict()
export type DeliveryOutcome = z.infer<typeof deliveryOutcomeSchema>
export const dependencyLinkSchema = z
  .object({
    blockerWorkItemId: z.uuid(),
    blockerTaskId: taskIdSchema,
    state: z.enum(['linked', 'failed']),
    error: z.string().max(500).nullable()
  })
  .strict()
export type DependencyLink = z.infer<typeof dependencyLinkSchema>
