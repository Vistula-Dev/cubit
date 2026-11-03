import { z } from 'zod'
import { pendingEditSchema } from './integrations/clickup/metadata.ts'
import type { WorkItemLifecycle } from './workItemLifecycle.ts'

export const taskSyncEvents = ['planning', 'implementing', 'review', 'completed'] as const
export type TaskSyncEvent = (typeof taskSyncEvents)[number]
export const taskSourceListSchema = z
  .object({
    id: z.string().regex(/^\d+$/),
    name: z.string(),
    statuses: z.array(z.string()),
    mappings: z.partialRecord(z.enum(taskSyncEvents), z.string().min(1))
  })
  .strict()
export const taskSourceBindingSchema = z
  .object({
    vendor: z.literal('clickup'),
    accountId: z.number().int().positive(),
    lists: z.array(taskSourceListSchema).min(1).max(50),
    commentFallback: z.boolean()
  })
  .strict()
export type TaskSourceBinding = z.infer<typeof taskSourceBindingSchema>

export function mappedTaskStatus(
  binding: TaskSourceBinding | null | undefined,
  listId: string,
  stage: WorkItemLifecycle
): string | undefined {
  return stage === 'draft'
    ? undefined
    : binding?.lists.find(({ id }) => id === listId)?.mappings[stage]
}

export const externalTaskSchema = z
  .object({
    vendor: z.literal('clickup'),
    id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    accountId: z.number().int().positive(),
    listId: z.string(),
    listIds: z.array(z.string()),
    keptRoute: z.string().nullable(),
    url: z.url().refine((url) => new URL(url).hostname === 'app.clickup.com'),
    status: z.string(),
    assignees: z.array(z.object({ id: z.number(), name: z.string() })),
    priority: z.string().nullable(),
    dueDate: z.string().nullable(),
    syncedAt: z.iso.datetime(),
    availability: z.enum(['assigned', 'unassigned', 'unavailable', 'conflict']),
    notice: z.string().nullable(),
    keptAssignment: z.string().nullable(),
    touched: z.boolean(),
    archived: z.boolean(),
    lastEvent: z.string().nullable(),
    postedPRs: z.array(z.url()),
    writeError: z.string().nullable(),
    confirmedDescription: z.string().max(100_000).optional(),
    pendingEdit: pendingEditSchema.optional(),
    pendingScope: z
      .object({
        baseline: z.string(),
        content: z.string().max(100_000),
        acceptedRevisionId: z.uuid().nullable(),
        detectedAt: z.iso.datetime()
      })
      .strict()
      .optional()
  })
  .strict()
export type ExternalTask = z.infer<typeof externalTaskSchema>

export function clickUpPRReference(task: ExternalTask | undefined, body: string): string {
  if (!task) return body
  const reference = `CU-${task.id}`
  return new RegExp(`\\b${reference}(?![a-zA-Z0-9_-])`).test(body)
    ? body
    : `${body}\n\nClickUp: ${reference}`
}
