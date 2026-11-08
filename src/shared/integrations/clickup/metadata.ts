import { z } from 'zod'

export const clickUpEditSchema = z
  .object({
    action: z.literal('edit'),
    workItemId: z.uuid(),
    association: z
      .object({
        taskId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
        accountId: z.number().int().positive(),
        listId: z.string()
      })
      .strict(),
    baseline: z
      .object({
        name: z.string(),
        description: z.string(),
        status: z.string(),
        priority: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
        assigneeIds: z.array(z.number().int().positive()).optional(),
        labels: z.array(z.string()).optional()
      })
      .strict(),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(100_000),
    status: z.string().min(1).max(200).optional(),
    priority: z.number().int().min(1).max(4).nullable().optional(),
    dueDate: z.number().int().nonnegative().max(8_640_000_000_000_000).nullable().optional(),
    assigneeIds: z.array(z.number().int().positive()).max(100).optional(),
    labels: z.array(z.string().min(1).max(100)).max(100).optional()
  })
  .strict()
export type ClickUpEdit = z.infer<typeof clickUpEditSchema>
export const pendingEditSchema = z
  .object({
    command: clickUpEditSchema,
    mappingEvent: z.string().optional(),
    createdAt: z.iso.datetime(),
    state: z.enum(['pending', 'conflict', 'failed']),
    error: z.string().max(500).nullable()
  })
  .strict()
export const clickUpPriorities = ['urgent', 'high', 'normal', 'low'] as const

export const clickUpTaskOptionsSchema = z.object({
  statuses: z.array(z.string()),
  members: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
  multipleAssignees: z.boolean()
})
export type ClickUpTaskOptions = z.infer<typeof clickUpTaskOptionsSchema>
