import { ScrollArea, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { providerNames, type ProviderStatus } from '../../../shared/providers'
import UsageLimit from './UsageLimit'

interface UsageWindow {
  name: string
  usedPercent: number
  resetsAt?: number | null
}

const windowNames: Record<number, string> = { 300: '5h limit', 10080: 'Weekly limit' }
// Providers report windows by position; paid plans use 5-hour primary and weekly secondary windows.
const positionNames = { primary: '5h limit', secondary: 'Weekly limit' } as const

function windowName(position: keyof typeof positionNames, durationMins?: number | null): string {
  if (durationMins == null) return positionNames[position]
  if (windowNames[durationMins]) return windowNames[durationMins]
  if (durationMins % 1440 === 0) return `${durationMins / 1440}d limit`
  return durationMins % 60 === 0 ? `${durationMins / 60}h limit` : `${durationMins}m limit`
}

function usageWindows(status: ProviderStatus): UsageWindow[] {
  const groups = status.allowance?.rateLimitsByLimitId
  const buckets =
    groups && Object.keys(groups).length
      ? groups
      : status.allowance?.rateLimits
        ? { usage: status.allowance.rateLimits }
        : {}
  return Object.entries(buckets).flatMap(([bucket, limits]) =>
    (['primary', 'secondary'] as const).flatMap((position) => {
      const window = limits[position]
      if (!window) return []
      const prefix = bucket === 'usage' || bucket === status.id ? '' : `${bucket} · `
      return [{ ...window, name: prefix + windowName(position, window.windowDurationMins) }]
    })
  )
}

function unavailableReason(status: ProviderStatus): string {
  if (status.health === 'disabled' || !status.config.enabled) return 'Disabled.'
  if (status.health === 'unchecked') return 'Not checked yet.'
  if (status.health === 'unavailable')
    return status.lastFailure?.message ?? 'The provider is unavailable.'
  return status.allowanceFailure ?? 'No usage information is available.'
}

function ProviderUsage({ status }: { status: ProviderStatus }): React.JSX.Element {
  const windows = usageWindows(status)
  return (
    <Stack gap="xs">
      <Text fw={600} size="sm">
        {providerNames[status.id]}
      </Text>
      {windows.length ? (
        windows.map((window) => <UsageLimit key={window.name} {...window} />)
      ) : (
        <Text size="xs" className="text-foreground-secondary">
          {unavailableReason(status)}
        </Text>
      )}
    </Stack>
  )
}

export default function UsagePanel({ opened }: { opened: boolean }): React.JSX.Element {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  useEffect(() => {
    if (!opened) return
    void window.api.providers
      .request({ action: 'status' })
      .then((reply) => setStatuses(reply.statuses))
      .catch(() => setStatuses([]))
  }, [opened])
  return (
    <Stack gap="md" w={260}>
      <Text fw={600}>Usage</Text>
      {statuses.length ? (
        <ScrollArea.Autosize mah="70vh" offsetScrollbars>
          <Stack gap="md">
            {statuses.map((status) => (
              <ProviderUsage key={status.id} status={status} />
            ))}
          </Stack>
        </ScrollArea.Autosize>
      ) : (
        <Text size="sm">No usage information is available.</Text>
      )}
    </Stack>
  )
}
