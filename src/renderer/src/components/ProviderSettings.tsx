import {
  ActionIcon,
  Button,
  Card,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Title
} from '@mantine/core'
import { GearIcon } from '@phosphor-icons/react'
import SettingsContent from './SettingsContent'
import { useCallback, useEffect, useState } from 'react'
import {
  providerNames,
  defaultProviderConfig,
  type ProviderConfig,
  type ProviderRequest,
  type ProviderStatus
} from '../../../shared/providers'

type SendRequest = (request: ProviderRequest) => Promise<void>
interface StatusProps {
  status: ProviderStatus
  send: SendRequest
}
interface ConfigProps extends StatusProps {
  draft: ProviderConfig
  setDraft: (config: ProviderConfig) => void
}

function AllowanceStatus({ status }: Pick<StatusProps, 'status'>): React.JSX.Element {
  const buckets =
    status.allowance?.rateLimitsByLimitId ??
    (status.allowance?.rateLimits ? { codex: status.allowance.rateLimits } : {})
  const windows = Object.entries(buckets).flatMap(([bucket, limits]) =>
    (['primary', 'secondary'] as const).flatMap((name) =>
      limits[name] ? [{ id: `${bucket} ${name}`, ...limits[name] }] : []
    )
  )
  return (
    <Stack gap="xs">
      <Text fw={600}>Allowance</Text>
      {windows.length ? (
        windows.map((window) => (
          <Text key={window.id} size="sm">
            {window.id}: {window.usedPercent}% used
            {window.windowDurationMins != null && ` / ${window.windowDurationMins} minutes`}
            {window.resetsAt != null &&
              ` · resets ${new Date(window.resetsAt * 1000).toLocaleString()}`}
          </Text>
        ))
      ) : (
        <Text size="sm" c="dimmed">
          {status.allowanceFailure ?? 'Not available — no usage information reported.'}
        </Text>
      )}
    </Stack>
  )
}

function ProviderDiagnostics({ status }: Pick<StatusProps, 'status'>): React.JSX.Element {
  return (
    <Stack gap="xs" aria-live="polite">
      <Text>
        Health: {status.health} · {status.available ? 'Available' : 'Not available'}
      </Text>
      <Text size="sm">
        Runtime: {status.running ? 'Running' : 'Stopped'} ·{' '}
        {status.connection === 'owned'
          ? 'Managed by this application'
          : status.connection === 'external'
            ? 'Existing local server'
            : 'Disconnected'}
      </Text>
      <Text size="sm" className="break-all">
        Discovered executable: {status.executable ?? 'Not found'}
      </Text>
      <Text size="sm">
        Version: {status.version ?? 'Not checked'} · Models: {status.models.length}
      </Text>
      {status.id === 'codex' && (
        <Text size="sm">
          Authentication:{' '}
          {status.authenticated === null
            ? 'Not checked'
            : status.authenticated
              ? 'Signed in'
              : 'Sign-in required'}
        </Text>
      )}
      {status.checkedAt && (
        <Text size="sm" c="dimmed">
          Last check: {new Date(status.checkedAt).toLocaleString()}
        </Text>
      )}
      {status.lastFailure && (
        <Text size="sm" c="var(--color-foreground-secondary)">
          Last failure ({new Date(status.lastFailure.at).toLocaleString()}):{' '}
          {status.lastFailure.message}
        </Text>
      )}
      <AllowanceStatus status={status} />
    </Stack>
  )
}

function ProviderLocation({ status, draft, setDraft, send }: ConfigProps): React.JSX.Element {
  if (status.id !== 'codex') {
    const name = status.id === 'ollama' ? 'Ollama' : 'LM Studio'
    return (
      <NumberInput
        label={`Local ${name} port`}
        description={`Uses 127.0.0.1. Start connects to an existing server or launches ${name}.`}
        min={1024}
        max={65535}
        allowDecimal={false}
        value={draft.port}
        onChange={(value) => setDraft({ ...draft, port: Number(value) })}
      />
    )
  }
  return (
    <>
      <TextInput
        label="Codex home"
        description="Leave empty to use your normal Codex login and configuration."
        value={draft.home}
        onChange={(event) => setDraft({ ...draft, home: event.currentTarget.value })}
      />
      <Button variant="default" onClick={() => void send({ action: 'selectHome', id: status.id })}>
        Choose Codex home
      </Button>
    </>
  )
}

function RuntimeConfig({ status, draft, setDraft, send }: ConfigProps): React.JSX.Element {
  return (
    <>
      <Switch
        label="Enabled"
        styles={{
          track: {
            backgroundColor: draft.enabled
              ? 'var(--color-foreground-secondary)'
              : 'var(--color-background)',
            borderColor: 'var(--color-foreground-secondary)'
          },
          thumb: { backgroundColor: 'var(--color-foreground)' }
        }}
        checked={draft.enabled}
        onChange={(event) => setDraft({ ...draft, enabled: event.currentTarget.checked })}
      />
      <TextInput
        label="Executable path"
        description="Leave empty for automatic discovery. No shell commands or arguments."
        value={draft.executable}
        onChange={(event) => setDraft({ ...draft, executable: event.currentTarget.value })}
      />
      <Group>
        <Button
          variant="default"
          onClick={() => void send({ action: 'selectExecutable', id: status.id })}
        >
          Choose executable
        </Button>
        <Button variant="default" onClick={() => void send({ action: 'discover', id: status.id })}>
          Discover
        </Button>
      </Group>
      <ProviderLocation status={status} draft={draft} setDraft={setDraft} send={send} />
    </>
  )
}

function ModelConfig({ status, draft, setDraft }: Omit<ConfigProps, 'send'>): React.JSX.Element {
  const model = status.models.find((model) => model.id === draft.model)
  return (
    <>
      <Select
        label="Default model"
        placeholder={draft.model ? `Saved: ${draft.model} (refresh to verify)` : 'Provider default'}
        clearable
        searchable
        data={status.models.map((model) => ({ value: model.id, label: model.name }))}
        value={model?.id ?? null}
        onChange={(value) => setDraft({ ...draft, model: value ?? '', effort: '' })}
      />
      <Select
        label="Reasoning effort"
        placeholder={
          model?.defaultEffort ? `Provider default (${model.defaultEffort})` : 'Provider default'
        }
        clearable
        disabled={!model?.efforts?.length}
        data={model?.efforts ?? []}
        value={draft.effort || null}
        onChange={(value) => setDraft({ ...draft, effort: value ?? '' })}
      />
      {model?.efforts === null && (
        <Text size="sm" c="dimmed">
          This provider does not report supported effort levels.
          {model.thinking !== null &&
            ` Thinking: ${model.thinking ? 'supported' : 'not supported'}.`}
        </Text>
      )}
    </>
  )
}

function ProviderConfigForm({ status, send }: StatusProps): React.JSX.Element {
  const [draft, setDraft] = useState(status.config)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void send({ action: 'configure', id: status.id, config: draft })
      }}
    >
      <Stack>
        <RuntimeConfig status={status} draft={draft} setDraft={setDraft} send={send} />
        <ModelConfig status={status} draft={draft} setDraft={setDraft} />
        <Button type="submit" disabled={status.busy}>
          Save settings
        </Button>
        <Button
          className="!bg-background-secondary !text-foreground"
          variant="default"
          disabled={status.busy}
          onClick={() =>
            void send({
              action: 'configure',
              id: status.id,
              config: defaultProviderConfig(status.id)
            })
          }
        >
          Reset provider settings
        </Button>
      </Stack>
    </form>
  )
}

function CredentialControls({ status, send }: StatusProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text size="sm">
        API key:{' '}
        {status.hasCredential ? 'Stored with OS encryption' : 'Using your existing Codex login'}
      </Text>
      <Text size="sm" c="dimmed">
        Import a text file containing only an API key. Main reads and encrypts it; the key never
        enters this screen. The source file is not changed.
      </Text>
      {!status.secureStorage && (
        <Text size="sm">OS credential storage is unavailable. Key import is disabled.</Text>
      )}
      <Group>
        <Button
          variant="default"
          disabled={status.busy || !status.secureStorage}
          onClick={() => void send({ action: 'importCredential', id: status.id })}
        >
          Import API key
        </Button>
        <Button
          variant="default"
          disabled={status.busy || !status.hasCredential}
          onClick={() => void send({ action: 'clearCredential', id: status.id })}
        >
          Remove saved key
        </Button>
      </Group>
    </Stack>
  )
}

function ProviderCard({ status, send }: StatusProps): React.JSX.Element {
  const name = providerNames[status.id]
  return (
    <Card withBorder padding="lg">
      <Stack>
        <Title order={3}>{name}</Title>
        <ProviderDiagnostics status={status} />
        <Group>
          <Button
            disabled={!status.config.enabled || status.busy}
            onClick={() => void send({ action: 'refresh', id: status.id })}
          >
            {status.busy ? 'Checking…' : 'Refresh status and models'}
          </Button>
          <Button
            variant="default"
            disabled={!status.config.enabled || status.busy}
            onClick={() => void send({ action: 'start', id: status.id })}
          >
            Start / connect
          </Button>
          <Button
            variant="default"
            disabled={!status.busy && !status.running && status.connection === 'stopped'}
            onClick={() => void send({ action: 'stop', id: status.id })}
          >
            {status.busy ? 'Cancel' : status.connection === 'external' ? 'Disconnect' : 'Stop'}
          </Button>
        </Group>
        <ProviderConfigForm key={JSON.stringify(status.config)} status={status} send={send} />
        {status.id === 'codex' && <CredentialControls status={status} send={send} />}
      </Stack>
    </Card>
  )
}

function ProviderCards({
  statuses,
  error,
  search,
  send
}: {
  statuses: ProviderStatus[]
  error: string | null
  search: string
  send: SendRequest
}): React.JSX.Element {
  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Configure each runtime independently. Refresh connects to inspect models and health.
        Existing Ollama and LM Studio servers remain running when disconnected.
      </Text>
      {error && <Text role="alert">{error}</Text>}
      {statuses
        .filter(
          (status) =>
            !search ||
            `providers ${providerNames[status.id]} enabled executable path home port default model reasoning effort`
              .toLowerCase()
              .includes(search.toLowerCase())
        )
        .map((status) => (
          <ProviderCard key={status.id} status={status} send={send} />
        ))}
    </Stack>
  )
}

function ProviderSettingsContent(): React.JSX.Element {
  const [search, setSearch] = useState('')
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [error, setError] = useState<string | null>(null)
  const send = useCallback(async (request: ProviderRequest): Promise<void> => {
    try {
      const reply = await window.api.providers.request(request)
      setStatuses(reply.statuses)
      setError(reply.error)
    } catch {
      setError('Provider controls are unavailable. Open this application in Electron.')
    }
  }, [])
  useEffect(() => {
    const initial = setTimeout(() => void send({ action: 'status' }), 0)
    const timer = setInterval(() => void send({ action: 'status' }), 1000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [send])
  return (
    <SettingsContent
      search={search}
      onSearch={setSearch}
      providers={<ProviderCards statuses={statuses} error={error} search={search} send={send} />}
    />
  )
}

export default function ProviderSettings({
  compact = false
}: {
  compact?: boolean
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const open = (): void => setOpened(true)
    window.addEventListener('open-provider-settings', open)
    return () => window.removeEventListener('open-provider-settings', open)
  }, [])
  return (
    <>
      {compact ? (
        <ActionIcon
          aria-label="Settings"
          aria-pressed={opened}
          className="sidebar-button"
          onClick={() => setOpened(true)}
          size="lg"
          variant="subtle"
        >
          <GearIcon aria-hidden size={20} />
        </ActionIcon>
      ) : (
        <Group justify="flex-end" mb="md">
          <Button
            variant="default"
            leftSection={<GearIcon aria-hidden size={18} />}
            onClick={() => setOpened(true)}
          >
            Settings
          </Button>
        </Group>
      )}
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Settings"
        styles={{ close: { color: 'var(--color-foreground)' } }}
        size="xl"
        removeScrollProps={{ removeScrollBar: false }}
      >
        {opened && <ProviderSettingsContent />}
      </Modal>
    </>
  )
}
