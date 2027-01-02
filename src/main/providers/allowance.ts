import { z } from 'zod'
import { rateLimitSchema, type Allowance } from '../../shared/providers.ts'

export const rateLimitsUpdatedSchema = z.object({
  method: z.literal('account/rateLimits/updated'),
  params: z.object({
    rateLimits: rateLimitSchema.extend({
      limitId: z.string().min(1).max(200).nullable().optional()
    })
  })
})
export type RateLimitsUpdate = z.infer<typeof rateLimitsUpdatedSchema>['params']['rateLimits']

export function mergeAllowance(
  previous: Allowance | null,
  update: RateLimitsUpdate,
  mainLimitId: string,
  values: Map<string, string>,
  readAt: string
): Allowance | null {
  const id = update.limitId ?? mainLimitId
  let groups = previous?.groups ?? []
  let group = groups.find((entry) => entry.id === id)
  let windows = group?.windows ?? []
  let changed = false
  for (const position of ['primary', 'secondary'] as const) {
    const value = update[position]
    if (!value) continue
    const key = JSON.stringify([id, position])
    const serialized = JSON.stringify(value)
    if (values.get(key) === serialized) continue
    values.set(key, serialized)
    const window = {
      id: position,
      name: windows.find((entry) => entry.id === position)?.name ?? null,
      usedPercent: value.usedPercent,
      windowDurationMins: value.windowDurationMins ?? null,
      resetsAt: value.resetsAt ?? null,
      readAt
    }
    const index = windows.findIndex((entry) => entry.id === position)
    windows =
      index < 0 ? [...windows, window] : windows.map((entry, i) => (i === index ? window : entry))
    changed = true
  }
  if (!changed) return previous
  group = {
    id,
    name: id === mainLimitId ? null : id,
    kind: id === mainLimitId ? 'plan' : 'separate',
    ...group,
    windows
  }
  groups = groups.some((entry) => entry.id === id)
    ? groups.map((entry) => (entry.id === id ? group! : entry))
    : [...groups, group]
  return { groups }
}
