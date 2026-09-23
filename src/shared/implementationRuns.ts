import { z } from 'zod'
import { providerIdSchema } from './providers'

export const executionProfileSchema = z
  .object({
    target: z
      .object({
        providerId: providerIdSchema,
        modelId: z.string().min(1).max(200),
        effort: z.string().min(1).max(100).nullable()
      })
      .strict(),
    accessScope: z.enum(['read-only', 'workspace-write']),
    interactionMode: z.enum(['autonomous', 'supervised'])
  })
  .strict()
export type ExecutionProfile = z.infer<typeof executionProfileSchema>

export const implementationRunSchema = z
  .object({
    id: z.uuid(),
    profile: executionProfileSchema,
    status: z.enum(['starting', 'active', 'completed', 'interrupted', 'failed']),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    turnId: z.uuid().nullable()
  })
  .strict()
export type ImplementationRun = z.infer<typeof implementationRunSchema>
