import { AllowanceReadingError } from '../providerAllowances.ts'
import { homedir } from 'node:os'
import { z } from 'zod'
import type { Allowance, AllowanceAnswer } from '../../../shared/providers.ts'
import type { RateLimitsUpdate } from '../allowance.ts'
import { OwnedProcess } from '../OwnedProcess.ts'

const sessionMins = 5 * 60
const weekMins = 7 * 24 * 60
const monthMins = 30 * 24 * 60
const requestId = 'cubit-usage'
/** The limit id of Claude Code's account-wide 5-hour and weekly windows. */
export const claudeCodeLimitId = 'claude'

// `get_usage` utilization is already a 0-100 percentage.
const percent = z.number().min(0).nullable().optional()
const usageWindowSchema = z
  .object({ utilization: percent, resets_at: z.string().nullable().optional() })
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
          .object({
            five_hour: usageWindowSchema,
            seven_day: usageWindowSchema,
            model_scoped: z
              .array(
                z.object({
                  display_name: z.string().min(1).max(100),
                  utilization: percent,
                  resets_at: z.string().nullable().optional()
                })
              )
              .max(50)
              .nullable()
              .optional()
              .catch(null),
            spend: z.object({ enabled: z.boolean(), percent }).nullable().optional().catch(null),
            extra_usage: z
              .object({ is_enabled: z.boolean(), utilization: percent })
              .nullable()
              .optional()
              .catch(null)
          })
          .nullable()
          .optional()
      })
    }),
    z.object({ subtype: z.literal('error'), request_id: z.literal(requestId) })
  ])
})
type UsageWindow = z.infer<typeof usageWindowSchema>
type AllowanceWindow = Allowance['groups'][number]['windows'][number]

function allowanceWindow(
  window: UsageWindow,
  windowDurationMins: number,
  id: string
): AllowanceWindow | null {
  if (window?.utilization == null) return null
  const resetsAt = window.resets_at ? Date.parse(window.resets_at) : NaN
  return {
    id,
    name: null,
    readAt: new Date().toISOString(),
    usedPercent: Math.min(100, window.utilization),
    windowDurationMins,
    resetsAt: Number.isFinite(resetsAt) ? Math.floor(resetsAt / 1000) : null
  }
}

/**
 * Maps one stream-json line onto an Allowance. Returns undefined for lines that are not the usage
 * reply, null when the account has no subscription limits (API keys), and an Error on CLI failure.
 * Per-model weekly limits and monthly extra usage become extra limit groups beside the main one.
 */
export function claudeCodeUsageReply(value: unknown): AllowanceAnswer | Error | undefined {
  const line = usageResponseSchema.safeParse(value)
  if (!line.success) return undefined
  const reply = line.data.response
  if (reply.subtype === 'error') return new AllowanceReadingError({ reason: 'failed' })
  const limits = reply.response.rate_limits
  if (!reply.response.rate_limits_available) return { reason: 'apiKey' }
  if (!limits) return { reason: 'notReported' }
  const main = [
    allowanceWindow(limits.five_hour, sessionMins, 'primary'),
    allowanceWindow(limits.seven_day, weekMins, 'secondary')
  ].filter((window): window is AllowanceWindow => window !== null)
  const groups: Allowance['groups'] = [
    { id: claudeCodeLimitId, name: null, kind: 'plan', windows: main }
  ]
  for (const model of limits.model_scoped ?? []) {
    const window = allowanceWindow(model, weekMins, 'secondary')
    if (window && model.display_name !== claudeCodeLimitId)
      groups.push({
        id: model.display_name,
        name: model.display_name,
        kind: 'separate',
        windows: [window]
      })
  }
  const spend = limits.spend?.enabled
    ? limits.spend.percent
    : limits.extra_usage?.is_enabled
      ? limits.extra_usage.utilization
      : null
  if (spend != null) {
    const window = allowanceWindow({ utilization: spend }, monthMins, 'primary')
    if (window)
      groups.push({ id: 'Extra usage', name: 'Extra usage', kind: 'extraUsage', windows: [window] })
  }
  return groups.some((group) => group.windows.length) ? { groups } : { reason: 'notReported' }
}

const liveWindows = [
  ['five_hour', 'primary', sessionMins],
  ['seven_day', 'secondary', weekMins]
] as const

interface LiveWindow {
  utilization?: number
  resetsAt?: number
}

/**
 * Maps a mid-Turn `rate_limit_event` (utilization 0-1) onto a Codex rate-limit update. Current CLIs
 * report every window in `unifiedWindows`; older ones report only the window named by its type.
 */
export function claudeCodeRateLimitUpdate(
  info: LiveWindow & { rateLimitType?: string; unifiedWindows?: Record<string, LiveWindow> }
): RateLimitsUpdate | undefined {
  const windows = info.unifiedWindows ?? (info.rateLimitType ? { [info.rateLimitType]: info } : {})
  const update: RateLimitsUpdate = { limitId: claudeCodeLimitId }
  for (const [type, position, windowDurationMins] of liveWindows) {
    const window = windows[type]
    if (window?.utilization == null || !Number.isFinite(window.utilization)) continue
    update[position] = {
      usedPercent: Math.min(100, Math.max(0, Math.round(window.utilization * 100))),
      windowDurationMins,
      resetsAt: window.resetsAt != null && window.resetsAt > 0 ? Math.floor(window.resetsAt) : null
    }
  }
  return update.primary || update.secondary ? update : undefined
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
): Promise<AllowanceAnswer> {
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
    const fail = (): void => settle(() => reject(new AllowanceReadingError({ reason: 'noAnswer' })))
    const abort = (): void => fail()
    const child = new OwnedProcess({
      executable,
      args: [
        '--print',
        '--verbose',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json'
      ],
      env,
      cwd: homedir(),
      output: (value) => {
        const reply = claudeCodeUsageReply(value)
        if (reply instanceof Error) settle(() => reject(reply))
        else if (reply !== undefined) settle(() => resolve(reply))
      },
      onExit: () => fail()
    })
    const timer = setTimeout(() => fail(), timeout)
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    try {
      child.send({
        type: 'control_request',
        request_id: requestId,
        request: { subtype: 'get_usage' }
      })
    } catch {
      fail()
    }
  })
}
