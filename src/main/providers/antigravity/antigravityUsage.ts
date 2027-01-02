import { AllowanceReadingError } from '../providerAllowances.ts'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { z } from 'zod'
import type { Allowance, AllowanceAnswer } from '../../../shared/providers.ts'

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

  const groups: Allowance['groups'] = []
  for (const group of parsed.command.data.groups) {
    const groupName = (group.name?.trim() || 'Antigravity').slice(0, 200)
    const windows: Allowance['groups'][number]['windows'] = []
    for (const bucket of group.buckets ?? []) {
      const fraction = bucket.remaining_fraction
      if (fraction === undefined || !Number.isFinite(fraction)) continue
      windows.push({
        id: bucket.id,
        name: bucket.name?.trim() || null,
        usedPercent: clampPercent((1 - fraction) * 100),
        windowDurationMins: windowDurations[bucket.window ?? '']?.mins ?? null,
        resetsAt: parseResetSeconds(bucket.reset_time),
        readAt: new Date().toISOString()
      })
    }
    if (windows.length) groups.push({ id: groupName, name: groupName, kind: 'plan', windows })
  }
  return { groups }
}

/** Reads Antigravity account limits via `agy usage --json` (supported on Antigravity 1.5.22+). */
export function readAntigravityUsage(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<AllowanceAnswer> {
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
          if (/unexpected argument "usage"/i.test(stderr))
            return reject(
              new AllowanceReadingError({ reason: 'unsupportedVersion', neededVersion: '1.5.22' })
            )
          if (/please sign in/i.test(stderr))
            return reject(new AllowanceReadingError({ reason: 'signedOut' }))
          return reject(error)
        }
        const parsed = parseAntigravityUsageOutput(stdout)
        if (parsed) resolve(parsed.groups.length ? parsed : { reason: 'notReported' })
        else reject(new AllowanceReadingError({ reason: 'failed' }))
      }
    )
  })
}
