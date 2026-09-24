import { z } from 'zod'
import { executionLimitsSchema } from './executionProposal.ts'
import { providerIdSchema } from './providers.ts'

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
    interactionMode: z.enum(['autonomous', 'supervised']),
    executionLimits: executionLimitsSchema.default({ wallClockMinutes: 90 })
  })
  .strict()
export type ExecutionProfile = z.infer<typeof executionProfileSchema>

export const implementationRunSchema = z
  .object({
    id: z.uuid(),
    profile: executionProfileSchema,
    status: z.enum([
      'starting',
      'active',
      'paused',
      'completed',
      'interrupted',
      'failed',
      'cancelled'
    ]),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    turnId: z.uuid().nullable(),
    stageResult: z
      .object({
        content: z.string().max(1_000_000),
        changedFiles: z.array(z.string().max(4096)).max(10_000),
        committedDiff: z.string().max(10_000_000).default(''),
        workingTreeDiff: z.string().max(10_000_000).default(''),
        acceptedAt: z.iso.datetime()
      })
      .strict()
      .nullable()
      .default(null),
    actionLedger: z
      .array(
        z
          .object({
            type: z.enum(['command', 'fileChange', 'tool', 'permission', 'userInput', 'failure']),
            title: z.string().min(1).max(500),
            status: z.enum(['inProgress', 'completed', 'failed', 'declined', 'pending']),
            exitCode: z.number().int().nullable().optional(),
            timestamp: z.iso.datetime()
          })
          .strict()
      )
      .default([])
  })
  .strict()
export type ImplementationRun = z.infer<typeof implementationRunSchema>
