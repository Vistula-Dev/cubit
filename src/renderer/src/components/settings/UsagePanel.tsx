import { IconButton } from '../IconButton'
import { Group, ScrollArea, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { providerNames, type ProviderStatus } from '../../../../shared/providers'
import { formatMessageTimestamp } from '../../utils/formatMessageTimestamp'
import { useProviderStatuses } from '../modelTargets/useProviderStatuses'
import { allowanceUnavailable, oldestUsageReadAt, usageWindows } from './usageWindows'
import { UsageLimit } from './UsageLimit'

function unavailableReason(status: ProviderStatus): string {
  if (status.health === 'disabled' || !status.config.enabled) return 'Disabled.'
  if (status.health === 'unchecked') return 'Not checked yet.'
  if (status.health === 'unavailable')
    return status.lastFailure?.message ?? 'The provider is unavailable.'
  return allowanceUnavailable(status, 'No usage information is available.')
}

function ProviderUsage({ status }: { status: ProviderStatus }): React.JSX.Element {
  const windows = usageWindows(status)
  const oldest = oldestUsageReadAt(windows)
  return (
    <Stack gap="xs">
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text fw={600} size="sm">
          {providerNames[status.id]}
        </Text>
        {oldest && (
          <Text size="xs" className="text-foreground-secondary">
            Updated {formatMessageTimestamp(oldest)}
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
  const { statuses, send } = useProviderStatuses(opened)
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => {
    if (opened) void send({ action: 'usage' })
  }, [opened, send])
  const refresh = (): void => {
    setRefreshing(true)
    void send({ action: 'usage' }).finally(() => setRefreshing(false))
  }
  return { statuses, refreshing, refresh }
}

export function UsagePanel({ opened }: { opened: boolean }): React.JSX.Element {
  const { statuses, refreshing, refresh } = useProviderUsage(opened)
  return (
    <Stack gap="md" w={280}>
      <Group justify="space-between">
        <Text fw={600}>Usage</Text>
        <IconButton
          label="Refresh usage"
          icon={<ArrowClockwiseIcon aria-hidden size={16} />}
          loading={refreshing}
          onClick={refresh}
        />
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
