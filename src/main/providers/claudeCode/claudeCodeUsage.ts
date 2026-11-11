import { homedir } from 'node:os'
import { z } from 'zod'
import type { Allowance } from '../../../shared/providers.ts'
import { OwnedProcess } from '../OwnedProcess.ts'

const sessionMins = 5 * 60
const weekMins = 7 * 24 * 60
const requestId = 'cubit-usage'

// `get_usage` utilization is already a 0-100 percentage.
const usageWindowSchema = z
  .object({ utilization: z.number().min(0).nullable(), resets_at: z.string().nullable() })
  .nullable()
  .optional()
const usageResponseSchema = z.object({
  type: z.literal('control_response'),
  response: z.discriminatedUnion('subtype', [
    z.object({
      subtype: z.literal('success'),
      request_id: z.literal(requestId),
      response: z.object({
        rate_limits_available: z.boolean(),
        rate_limits: z
          .object({ five_hour: usageWindowSchema, seven_day: usageWindowSchema })
          .nullable()
          .optional()
      })
    }),
    z.object({ subtype: z.literal('error'), request_id: z.literal(requestId) })
  ])
})
type UsageWindow = z.infer<typeof usageWindowSchema>

type AllowanceWindow = NonNullable<NonNullable<Allowance['rateLimits']>['primary']>

function allowanceWindow(window: UsageWindow, windowDurationMins: number): AllowanceWindow | null {
  if (window?.utilization == null) return null
  const resetsAt = window.resets_at ? Date.parse(window.resets_at) : NaN
  return {
    usedPercent: Math.min(100, window.utilization),
    windowDurationMins,
    resetsAt: Number.isFinite(resetsAt) ? Math.floor(resetsAt / 1000) : null
  }
}

/**
 * Maps one stream-json line onto an Allowance. Returns undefined for lines that are not the usage
 * reply, null when the account has no subscription limits (API keys), and an Error on CLI failure.
 */
export function claudeCodeUsageReply(value: unknown): Allowance | null | Error | undefined {
  const line = usageResponseSchema.safeParse(value)
  if (!line.success) return undefined
  const reply = line.data.response
  if (reply.subtype === 'error') return new Error('Claude Code could not read usage limits.')
  const limits = reply.response.rate_limits
  if (!reply.response.rate_limits_available || !limits) return null
  return {
    rateLimits: {
      primary: allowanceWindow(limits.five_hour, sessionMins),
      secondary: allowanceWindow(limits.seven_day, weekMins)
    }
  }
}

/**
 * Reads subscription limits through the CLI's `get_usage` control request. No Turn is started, so
 * this costs no tokens.
 */
export function readClaudeCodeUsage(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  timeout = 15000
): Promise<Allowance | null> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (finish: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      void child.stop()
      finish()
    }
    const fail = (message: string): void => settle(() => reject(new Error(message)))
    const abort = (): void => fail('Usage request cancelled.')
    const child = new OwnedProcess(
      executable,
      ['--print', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json'],
      env,
      homedir(),
      (value) => {
        const reply = claudeCodeUsageReply(value)
        if (reply instanceof Error) fail(reply.message)
        else if (reply !== undefined) settle(() => resolve(reply))
      },
      () => fail('Claude Code exited before reporting usage limits.')
    )
    const timer = setTimeout(
      () => fail('Claude Code did not report usage limits in time.'),
      timeout
    )
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    try {
      child.send({
        type: 'control_request',
        request_id: requestId,
        request: { subtype: 'get_usage' }
      })
    } catch {
      fail('Claude Code did not accept the usage request.')
    }
  })
}
