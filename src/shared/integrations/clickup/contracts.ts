import { z } from 'zod'
import {
  externalTaskSchema,
  taskSourceBindingSchema,
  taskSourceListSchema
} from '../../taskSources.ts'

const item = { workItemId: z.uuid() }
export const clickUpRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('connect'), token: z.string().trim().min(1).max(4096) }).strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
  z
    .object({ action: z.literal('lists'), ids: z.array(z.string().regex(/^\d+$/)).min(1).max(50) })
    .strict(),
  z
    .object({
      action: z.literal('bind'),
      projectId: z.uuid(),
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
  z
    .object({
      action: z.literal('edit'),
      ...item,
      baseline: z.object({ name: z.string(), description: z.string() }).strict(),
      name: z.string().trim().min(1).max(200),
      description: z.string().max(100_000)
    })
    .strict(),
  z.object({ action: z.literal('status'), ...item, status: z.string().min(1).max(200) }).strict()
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
