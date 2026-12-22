import { z } from 'zod'
import { executionInputSchema } from './executionInput.ts'
import { executionLimitsSchema } from './difficultyEstimate.ts'
import { providerIdSchema } from './providers.ts'
import { skillMethodSchema } from './skillMethods.ts'

const runNameAdjectives = [
  'amber',
  'brisk',
  'calm',
  'clever',
  'copper',
  'coral',
  'cosmic',
  'crisp',
  'eager',
  'gentle',
  'golden',
  'grand',
  'happy',
  'hidden',
  'ivory',
  'joyful',
  'kind',
  'lively',
  'long',
  'lucky',
  'mellow',
  'misty',
  'nimble',
  'quiet',
  'rapid',
  'silver',
  'steady',
  'sunny',
  'swift',
  'vivid',
  'warm',
  'wild'
] as const

const runNameNouns = [
  'badger',
  'brook',
  'cedar',
  'cloud',
  'comet',
  'crane',
  'dawn',
  'ember',
  'falcon',
  'fern',
  'field',
  'flower',
  'forest',
  'fox',
  'garden',
  'grove',
  'harbor',
  'hawk',
  'hill',
  'house',
  'lake',
  'maple',
  'meadow',
  'moon',
  'oak',
  'otter',
  'pine',
  'river',
  'sparrow',
  'star',
  'stone',
  'willow'
] as const

export function implementationRunDisplayName(id: string): string {
  const compactId = id.replaceAll('-', '')
  const adjective =
    runNameAdjectives[Number.parseInt(compactId.slice(0, 8), 16) % runNameAdjectives.length]
  const noun = runNameNouns[Number.parseInt(compactId.slice(8, 16), 16) % runNameNouns.length]
  return `${adjective}_${noun}`
}

export const conversationModelTargetSchema = z
  .object({
    providerId: providerIdSchema,
    modelId: z.string().min(1).max(200),
    effort: z.string().min(1).max(100).nullable()
  })
  .strict()

export const activityStatusSchema = z.enum([
  'inProgress',
  'completed',
  'failed',
  'declined',
  'pending'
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

export const implementationRunSchema = z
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
            status: activityStatusSchema,
            exitCode: z.number().int().nullable().optional(),
            timestamp: z.iso.datetime()
          })
          .strict()
      )
      .default([])
  })
  .strict()
export type ImplementationRun = z.infer<typeof implementationRunSchema>
