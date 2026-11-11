import { ActionIcon, Group, ScrollArea, Stack, Text, Tooltip } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { providerNames, type ProviderStatus } from '../../../shared/providers'
import { formatMessageTimestamp } from '../utils/formatMessageTimestamp'
import { usageWindows } from '../utils/usageWindows'
import UsageLimit from './UsageLimit'

// Live limit updates land in the main process; an open panel picks them up at this interval.
const statusPollMs = 15000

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
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text fw={600} size="sm">
          {providerNames[status.id]}
        </Text>
        {windows.length > 0 && status.allowanceCheckedAt && (
          <Text size="xs" className="text-foreground-secondary">
            Updated {formatMessageTimestamp(status.allowanceCheckedAt)}
          </Text>
        )}
      </Group>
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

function useProviderUsage(opened: boolean): {
  statuses: ProviderStatus[]
  refreshing: boolean
  refresh: () => void
} {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const request = useCallback(
    (action: 'status' | 'usage') =>
      window.api.providers
        .request({ action })
        .then((reply) => setStatuses(reply.statuses))
        .catch(() => setStatuses([])),
    []
  )
  useEffect(() => {
    if (!opened) return
    void request('usage')
    const timer = setInterval(() => void request('status'), statusPollMs)
    return () => clearInterval(timer)
  }, [opened, request])
  const refresh = (): void => {
    setRefreshing(true)
    void request('usage').finally(() => setRefreshing(false))
  }
  return { statuses, refreshing, refresh }
}

export default function UsagePanel({ opened }: { opened: boolean }): React.JSX.Element {
  const { statuses, refreshing, refresh } = useProviderUsage(opened)
  return (
    <Stack gap="md" w={280}>
      <Group justify="space-between">
        <Text fw={600}>Usage</Text>
        <Tooltip label="Refresh usage">
          <ActionIcon
            aria-label="Refresh usage"
            className="sidebar-button"
            loaderProps={{ color: 'var(--color-foreground-secondary)', size: 14 }}
            loading={refreshing}
            onClick={refresh}
            size="md"
            variant="subtle"
          >
            <ArrowClockwiseIcon aria-hidden size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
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
