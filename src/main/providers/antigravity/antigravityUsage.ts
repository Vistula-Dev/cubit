import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { z } from 'zod'
import type { Allowance } from '../../../shared/providers.ts'

const usageBucketSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  window: z.string().optional(),
  remaining_fraction: z.number().optional(),
  reset_time: z.string().optional()
})

const usageOutputSchema = z.object({
  status: z.string(),
  command: z.object({
    name: z.literal('usage'),
    data: z.object({
      groups: z.array(
        z.object({
          name: z.string().optional(),
          buckets: z.array(usageBucketSchema).optional()
        })
      )
    })
  })
})

const windowDurations: Record<string, { position: 'primary' | 'secondary'; mins: number }> = {
  '5h': { position: 'primary', mins: 300 },
  weekly: { position: 'secondary', mins: 10080 }
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function parseResetSeconds(value: string | undefined): number | null {
  if (!value) return null
  const ms = Date.parse(value)
  if (!Number.isFinite(ms) || ms <= 0) return null
  return Math.floor(ms / 1000)
}

/** Maps `agy usage --json` stdout into Cubit's `Allowance` structure. */
export function parseAntigravityUsageOutput(stdout: string): Allowance | null {
  let parsed: z.infer<typeof usageOutputSchema>
  try {
    parsed = usageOutputSchema.parse(JSON.parse(stdout.trim()))
  } catch {
    return null
  }
  if (parsed.status !== 'SUCCESS') return null

  const groups: Record<
    string,
    {
      primary?: { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }
      secondary?: {
        usedPercent: number
        windowDurationMins: number | null
        resetsAt: number | null
      }
    }
  > = {}

  for (const group of parsed.command.data.groups) {
    const groupName = (group.name?.trim() || 'Antigravity').slice(0, 200)
    for (const bucket of group.buckets ?? []) {
      const fraction = bucket.remaining_fraction
      if (fraction === undefined || !Number.isFinite(fraction)) continue
      const mapped = windowDurations[bucket.window ?? '']
      const entry = (groups[groupName] ??= {})
      const window = {
        usedPercent: clampPercent((1 - fraction) * 100),
        windowDurationMins: mapped?.mins ?? null,
        resetsAt: parseResetSeconds(bucket.reset_time)
      }
      if (mapped?.position === 'secondary') {
        entry.secondary = window
      } else if (!entry.primary) {
        entry.primary = window
      } else if (!entry.secondary) {
        entry.secondary = window
      }
    }
  }

  const keys = Object.keys(groups)
  if (!keys.length) return null
  if (keys.length === 1) return { rateLimits: groups[keys[0]] }
  return { rateLimitsByLimitId: groups }
}

/** Reads Antigravity account limits via `agy usage --json` (supported on Antigravity 1.5.22+). */
export function readAntigravityUsage(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<Allowance | null> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      ['usage', '--json'],
      {
        env,
        cwd: homedir(),
        signal,
        timeout: 20_000,
        windowsHide: true,
        maxBuffer: 256 * 1024
      },
      (error, stdout, stderr) => {
        if (error) {
          if (/unexpected argument "usage"|please sign in/i.test(stderr)) return resolve(null)
          return reject(error)
        }
        resolve(parseAntigravityUsageOutput(stdout))
      }
    )
  })
}
