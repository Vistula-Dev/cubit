import type { ProviderStatus } from '../../../../shared/providers'

export interface UsageWindow {
  name: string
  usedPercent: number
  resetsAt?: number | null
}

const windowNames: Record<number, string> = {
  300: '5h limit',
  10080: 'Weekly limit',
  43200: 'Monthly limit'
}
// Providers report windows by position; paid plans use 5-hour primary and weekly secondary windows.
const positionNames = { primary: '5h limit', secondary: 'Weekly limit' } as const

function windowName(position: keyof typeof positionNames, durationMins?: number | null): string {
  if (durationMins == null) return positionNames[position]
  if (windowNames[durationMins]) return windowNames[durationMins]
  if (durationMins % 1440 === 0) return `${durationMins / 1440}d limit`
  return durationMins % 60 === 0 ? `${durationMins / 60}h limit` : `${durationMins}m limit`
}

/** Every reported allowance window of a provider, named by duration and limit group. */
export function usageWindows(status: ProviderStatus): UsageWindow[] {
  const groups = status.allowance?.rateLimitsByLimitId
  const buckets =
    groups && Object.keys(groups).length
      ? groups
      : status.allowance?.rateLimits
        ? { [status.id]: status.allowance.rateLimits }
        : {}
  return Object.entries(buckets).flatMap(([bucket, limits]) =>
    (['primary', 'secondary'] as const).flatMap((position) => {
      const window = limits[position]
      if (!window) return []
      const prefix = bucket === status.id ? '' : `${bucket} · `
      return [{ ...window, name: prefix + windowName(position, window.windowDurationMins) }]
    })
  )
}
