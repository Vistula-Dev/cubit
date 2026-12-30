import { z } from 'zod'
import { executionInputSchema } from '../ideas/executionInput.ts'
import { executionLimitsSchema } from './difficultyEstimate.ts'
import { conversationModelTargetSchema } from '../modelTargets.ts'
import { skillMethodSchema } from '../skillMethods.ts'

export const activityStatusSchema = z.enum([
  'inProgress',
  'completed',
  'failed',
  'declined',
  'pending',
  /** A request that nobody answered before its Turn ended. */
  'expired'
])

export const executionProfileSchema = z
  .object({
    target: conversationModelTargetSchema,
    accessScope: z.enum(['read-only', 'workspace-write']),
    interactionMode: z.enum(['autonomous', 'supervised']),
    executionLimits: executionLimitsSchema.default({ wallClockMinutes: 90 })
  })
  .strict()
export type ExecutionProfile = z.infer<typeof executionProfileSchema>

export const runSchema = z
  .object({
    id: z.uuid(),
    profile: executionProfileSchema,
    method: skillMethodSchema.optional(),
    executionInput: executionInputSchema.optional(),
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
        committedDiff: z.string().max(10_000_000).optional(),
        workingTreeDiff: z.string().max(10_000_000).optional(),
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
            status: activityStatusSchema,
            exitCode: z.number().int().nullable().optional(),
            timestamp: z.iso.datetime()
          })
          .strict()
      )
      .default([])
  })
  .strict()
export type Run = z.infer<typeof runSchema>
