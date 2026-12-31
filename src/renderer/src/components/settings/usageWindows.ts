import type { ProviderStatus } from '../../../../shared/providers'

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
export function allowanceUnavailable(): string {
  return 'No usage information is available.'
}

export function oldestUsageReadAt(windows: UsageWindow[]): string | undefined {
  return windows.map((window) => window.readAt).sort()[0]
}
