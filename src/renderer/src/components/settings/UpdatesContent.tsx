import { Button, Code, Group, Stack, Text } from '@mantine/core'
import { ArrowCircleUpIcon, ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useAppUpdate } from './useAppUpdate'
import { settingsButtonClass } from './SettingsJson'
import {
  isHostedProvider,
  providerNames,
  type ProviderRequest,
  type ProviderStatus
} from '../../../../shared/providers'
import type { AppUpdateState } from '../../../../shared/appUpdates'

type SendRequest = (request: ProviderRequest) => Promise<void>
const buttonClass = `${settingsButtonClass} disabled:!opacity-50`
const commandClass =
  '!whitespace-pre-wrap !break-all !bg-background-secondary !text-foreground-secondary'

function appUpdateMessage(state: AppUpdateState | null): string {
  switch (state?.status) {
    case undefined:
    case 'disabled':
      return 'Updates are available in installed builds only.'
    case 'checking':
      return 'Checking for updates…'
    case 'downloading':
      return `Downloading v${state.version} (${Math.round(state.percent ?? 0)}%).`
    case 'downloaded':
      return `v${state.version} is ready. Restart Cubit to install it.`
    case 'error':
      return `Update check failed: ${state.message}`
    case 'idle':
      return state.checkedAt
        ? `Up to date. Last checked ${new Date(state.checkedAt).toLocaleString()}.`
        : 'Up to date.'
  }
}

function AppUpdateSection(): React.JSX.Element {
  const { state, error, request } = useAppUpdate()
  return (
    <Stack component="section" aria-label="Cubit" gap="sm">
      <Text component="h3" size="sm" fw={600}>
        Cubit {state ? `v${state.currentVersion}` : ''}
      </Text>
      <Text size="sm" aria-live="polite">
        {appUpdateMessage(state)}
      </Text>
      {error && (
        <Text role="alert" size="sm" className="text-danger">
          {error}
        </Text>
      )}
      <Group gap="xs">
        <Button
          className={buttonClass}
          size="xs"
          leftSection={<ArrowClockwiseIcon size={15} aria-hidden />}
          disabled={state?.status !== 'idle' && state?.status !== 'error'}
          onClick={() => void request('check')}
        >
          Check for updates
        </Button>
        <Button
          className={buttonClass}
          size="xs"
          leftSection={<ArrowCircleUpIcon size={15} aria-hidden />}
          disabled={state?.status !== 'downloaded'}
          onClick={() => void request('install')}
        >
          Restart to update
        </Button>
      </Group>
    </Stack>
  )
}

function ProviderUpdateRow({
  status,
  send
}: {
  status: ProviderStatus
  send: SendRequest
}): React.JSX.Element {
  const update = status.update
  return (
    <Stack gap={6}>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm">
          {providerNames[status.id]} {status.version ? `v${status.version}` : ''}
          {update ? ` → v${update.latest}` : ' · Up to date'}
        </Text>
        <Button
          className={buttonClass}
          size="xs"
          disabled={!update || status.busy}
          onClick={() => void send({ action: 'update', id: status.id })}
        >
          {status.busy ? 'Working…' : 'Update'}
        </Button>
      </Group>
      {update && (
        <Code block className={commandClass}>
          {update.command}
        </Code>
      )}
      {update && status.lastFailure && (
        <Text size="sm" c="dimmed">
          Last failure: {status.lastFailure.message}
        </Text>
      )}
    </Stack>
  )
}

function ProviderUpdateSection({
  statuses,
  send
}: {
  statuses: ProviderStatus[]
  send: SendRequest
}): React.JSX.Element {
  const installed = statuses.filter(
    (status) => isHostedProvider(status.id) && status.config.enabled
  )
  const outdated = installed.filter((status) => status.update && !status.busy)
  return (
    <Stack
      component="section"
      aria-label="Coding agents"
      gap="sm"
      className="border-t border-foreground-secondary/20 pt-4"
    >
      <Group justify="space-between">
        <Text component="h3" size="sm" fw={600}>
          Coding agents
        </Text>
        <Button
          className={buttonClass}
          size="xs"
          leftSection={<ArrowCircleUpIcon size={15} aria-hidden />}
          disabled={!outdated.length}
          onClick={() => void Promise.all(outdated.map(({ id }) => send({ action: 'update', id })))}
        >
          Update all
        </Button>
      </Group>
      <Text size="sm" c="dimmed">
        Each CLI is updated the way it was installed. Cubit stops the agent first; updates wait
        until no Run or Conversation Turn is active.
      </Text>
      {installed.map((status) => (
        <ProviderUpdateRow key={status.id} status={status} send={send} />
      ))}
    </Stack>
  )
}

export function UpdatesContent({
  statuses,
  send
}: {
  statuses: ProviderStatus[]
  send: SendRequest
}): React.JSX.Element {
  return (
    <Stack gap="lg">
      <AppUpdateSection />
      <ProviderUpdateSection statuses={statuses} send={send} />
    </Stack>
  )
}
