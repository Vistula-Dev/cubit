import { z } from 'zod'
import { providerIdSchema } from './providers.ts'

export const retryActionModeSchema = z.enum(['resume', 'restartMethod'])
export type RetryActionMode = z.infer<typeof retryActionModeSchema>

export const retryStageSchema = z.enum(['planning', 'implementation', 'review'])
export type RetryStage = z.infer<typeof retryStageSchema>

export const retrySkillChangeSchema = z
  .object({
    name: z.string().min(1).max(200),
    kind: z.enum(['updated', 'added', 'removed'])
  })
  .strict()
export type RetrySkillChange = z.infer<typeof retrySkillChangeSchema>

export const retryApprovalStatusSchema = z.enum([
  'stillApplies',
  'lostAfterRestart',
  'notCarried',
  'none'
])
export type RetryApprovalStatus = z.infer<typeof retryApprovalStatusSchema>

export const retrySummarySchema = z
  .object({
    mode: retryActionModeSchema,
    stage: retryStageSchema,
    actionSummary: z.string().min(1).max(500),
    expectedTurnId: z.uuid().nullable(),
    history: z
      .object({
        retainedTurns: z.number().int().nonnegative(),
        continuesRun: z.boolean(),
        description: z.string().min(1).max(500)
      })
      .strict(),
    workspaceChangesNote: z.string().min(1).max(200),
    attachments: z
      .object({
        files: z.array(z.string().min(1).max(255)).max(64),
        resent: z.literal(false)
      })
      .strict(),
    model: z
      .object({
        providerId: providerIdSchema.nullable(),
        label: z.string().min(1).max(300).nullable(),
        available: z.boolean(),
        reason: z.string().max(500).nullable()
      })
      .strict(),
    method: z
      .object({
        label: z.string().min(1).max(500),
        skills: z.array(z.string().min(1).max(200)).max(32),
        changes: z.array(retrySkillChangeSchema).max(64),
        available: z.boolean(),
        reason: z.string().max(500).nullable()
      })
      .strict(),
    branch: z
      .object({
        name: z.string().min(1).max(500).nullable(),
        available: z.boolean(),
        reason: z.string().max(500).nullable()
      })
      .strict(),
    accessLevel: z
      .object({
        permission: z.enum(['restricted', 'alwaysAsk', 'allowSafe', 'allowAll']),
        label: z.string().min(1).max(200)
      })
      .strict(),
    timeLimit: z
      .object({
        wallClockMinutes: z.number().int().positive().nullable(),
        restartsPerTurn: z.boolean(),
        label: z.string().min(1).max(300)
      })
      .strict(),
    approvals: z
      .object({
        status: retryApprovalStatusSchema,
        message: z.string().min(1).max(500)
      })
      .strict(),
    available: z.boolean(),
    blockers: z.array(z.string().min(1).max(500)).max(32)
  })
  .strict()
export type RetrySummary = z.infer<typeof retrySummarySchema>
