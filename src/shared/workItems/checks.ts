import { z } from 'zod'

export const checkTimeoutMinutes = 10

export const projectCheckSchema = z
  .object({
    id: z.uuid(),
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((value) => !/[\r\n]/.test(value)),
    script: z.string().trim().min(1).max(100_000)
  })
  .strict()
export type ProjectCheck = z.infer<typeof projectCheckSchema>

export const checkOutcomeSchema = z.enum(['pass', 'fail', 'cancelled', 'timeout'])
export type CheckOutcome = z.infer<typeof checkOutcomeSchema>

export const checkResultSchema = z
  .object({
    checkId: z.uuid(),
    name: z.string().min(1).max(200),
    command: z.string().min(1).max(100_000),
    workingDirectory: z.string().min(1).max(4096),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    exitCode: z.number().int().nullable(),
    stdout: z.string().max(1_000_000),
    stderr: z.string().max(1_000_000),
    outcome: checkOutcomeSchema
  })
  .strict()
export type CheckResult = z.infer<typeof checkResultSchema>
