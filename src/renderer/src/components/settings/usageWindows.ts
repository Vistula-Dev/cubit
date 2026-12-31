import { providerNames, type ProviderStatus } from '../../../../shared/providers.ts'

export interface UsageWindow {
  name: string
  usedPercent: number
  resetsAt: number | null
  readAt: string
}
const windowNames: Record<number, string> = {
  300: '5h limit',
  10080: 'Weekly limit',
  43200: 'Monthly limit'
}
function windowName(id: string, duration: number | null): string {
  if (duration == null) return id === 'secondary' ? 'Weekly limit' : '5h limit'
  if (windowNames[duration]) return windowNames[duration]
  if (duration % 1440 === 0) return `${duration / 1440}d limit`
  return duration % 60 === 0 ? `${duration / 60}h limit` : `${duration}m limit`
}
export function usageWindows(status: ProviderStatus): UsageWindow[] {
  return (status.allowance?.groups ?? []).flatMap((group) =>
    group.windows.map((window) => ({
      ...window,
      name: `${group.name ? `${group.name} \u00b7 ` : ''}${window.name ?? windowName(window.id, window.windowDurationMins)}`
    }))
  )
}
/** Says why a provider has no limits to show; `fallback` covers a provider that reported nothing. */
export function allowanceUnavailable(
  { id, allowanceStatus }: ProviderStatus,
  fallback: string
): string {
  switch (allowanceStatus?.reason) {
    case undefined:
    case 'notReported':
      return fallback
    case 'apiKey':
    case 'noPlanLimits':
    case 'notSupported':
      return `This ${providerNames[id]} account has no subscription limits.`
    default:
      return 'Allowance information is unavailable for this account or provider version.'
  }
}

export function oldestUsageReadAt(windows: UsageWindow[]): string | undefined {
  return windows.map((window) => window.readAt).sort()[0]
}
