import { z } from 'zod'

export const taskEditSchema = z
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
export type TaskEdit = z.infer<typeof taskEditSchema>
export const pendingEditSchema = z
  .object({
    command: taskEditSchema,
    mappingEvent: z.string().optional(),
    createdAt: z.iso.datetime(),
    state: z.enum(['pending', 'conflict', 'failed']),
    error: z.string().max(500).nullable()
  })
  .strict()
export const taskPriorities = ['urgent', 'high', 'normal', 'low'] as const

/** The number a priority has in an edit, or null for none and for names Cubit does not know. */
export function taskPriorityNumber(name: string | null | undefined): number | null {
  return taskPriorities.findIndex((priority) => priority === name) + 1 || null
}

export const taskOptionsSchema = z.object({
  statuses: z.array(z.string()),
  members: z.array(z.object({ id: z.number().int().positive(), name: z.string() })),
  multipleAssignees: z.boolean()
})
export type TaskEditOptions = z.infer<typeof taskOptionsSchema>

export const taskFieldLabels = {
  name: 'Title',
  description: 'Description',
  status: 'Business status',
  priority: 'Priority',
  dueDate: 'Due date',
  assigneeIds: 'Assignees',
  labels: 'Labels'
} as const
export const taskUploadFieldSchema = z.object({
  field: z.enum(Object.keys(taskFieldLabels) as (keyof typeof taskFieldLabels)[]),
  result: z.enum(['alreadyUpdated', 'uploaded'])
})
export type TaskUploadField = z.infer<typeof taskUploadFieldSchema>
