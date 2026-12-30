import { z } from 'zod'
import { pendingEditSchema } from './metadata.ts'
import { deliveryOutcomeSchema, dependencyLinkSchema } from './publication.ts'
import type { WorkItemLifecycle } from '../../workItems/workItemLifecycle.ts'

export const taskSourceVendorSchema = z.enum(['clickup', 'github'])
export type TaskSourceVendor = z.infer<typeof taskSourceVendorSchema>
export const taskSourceNames: Record<TaskSourceVendor, { label: string; taskLabel: string }> = {
  clickup: { label: 'ClickUp', taskLabel: 'ClickUp task' },
  github: { label: 'GitHub Issues', taskLabel: 'GitHub Issue' }
}

export const taskSyncEvents = ['planning', 'implementing', 'review', 'completed'] as const
export type TaskSyncEvent = (typeof taskSyncEvents)[number]
export const taskSourceListSchema = z
  .object({
    id: z.string().regex(/^\d+$/),
    name: z.string(),
    /** The values a stage can be mapped to: statuses of a ClickUp List, labels of a repository. */
    statuses: z.array(z.string()),
    mappings: z.partialRecord(z.enum(taskSyncEvents), z.string().min(1))
  })
  .strict()
export type TaskSourceList = z.infer<typeof taskSourceListSchema>
/** When mapped updates are sent: right after the stage changes, or only with a refresh. */
export const stageUpdateTimingSchema = z.enum(['stage', 'refresh'])
export type StageUpdateTiming = z.infer<typeof stageUpdateTimingSchema>
export const taskSourceBindingSchema = z
  .object({
    vendor: taskSourceVendorSchema,
    accountId: z.number().int().positive(),
    lists: z.array(taskSourceListSchema).min(1).max(50),
    commentFallback: z.boolean(),
    /** The user's answer for this Project, for trackers that ask. Absent until it is given. */
    stageUpdates: stageUpdateTimingSchema.optional()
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
    vendor: taskSourceVendorSchema,
    id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    accountId: z.number().int().positive(),
    listId: z.string(),
    listIds: z.array(z.string()),
    keptRoute: z.string().nullable(),
    url: z
      .url()
      .refine(
        (url) =>
          URL.canParse(url) && ['app.clickup.com', 'github.com'].includes(new URL(url).hostname)
      ),
    labels: z.array(z.string()).optional(),
    status: z.string(),
    assignees: z.array(z.object({ id: z.number(), name: z.string() })),
    priority: z.string().nullable(),
    dueDate: z.string().nullable(),
    syncedAt: z.iso.datetime(),
    availability: z.enum(['assigned', 'unassigned', 'unavailable', 'conflict']),
    notice: z.string().nullable(),
    keptAssignment: z.string().nullable(),
    touched: z.boolean(),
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
      .optional(),
    dependencyLinks: z.array(dependencyLinkSchema).max(100).optional(),
    deliveries: z.array(deliveryOutcomeSchema).max(100).optional()
  })
  .strict()
  .refine((task) => {
    if (!URL.canParse(task.url)) return false
    const url = new URL(task.url)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (task.vendor === 'clickup'
        ? url.hostname === 'app.clickup.com'
        : url.hostname === 'github.com' &&
          task.id.startsWith(`${task.listId}_`) &&
          /^\d+_\d+$/.test(task.id) &&
          /^\/[^/]+\/[^/]+\/issues\/\d+$/.test(url.pathname))
    )
  }, 'Invalid external task identity or URL.')
export type ExternalTask = z.infer<typeof externalTaskSchema>

export function taskPRReference(task: ExternalTask | undefined, body: string): string {
  if (!task) return body
  if (task.vendor === 'github') {
    const url = task.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(
      `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+${url}(?![0-9/?#])`,
      'i'
    ).test(body)
      ? body
      : `${body}\n\nCloses ${task.url}`
  }
  const reference = `CU-${task.id}`
  return new RegExp(`\\b${reference}(?![a-zA-Z0-9_-])`).test(body)
    ? body
    : `${body}\n\nClickUp: ${reference}`
}
