import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Title,
  Tooltip
} from '@mantine/core'
import {
  ArrowCircleUpIcon,
  ArrowClockwiseIcon,
  GearIcon,
  PlayIcon,
  StopIcon
} from '@phosphor-icons/react'
import UsageLimit from './UsageLimit'
import { usageWindows } from '../utils/usageWindows'
import { useWorkbenchCommands } from './useWorkbenchCommands'
import SettingsContent from './SettingsContent'
import UpdatesContent from './UpdatesContent'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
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

const secondaryButton =
  '!border-foreground-secondary/30 !bg-background !text-foreground hover:!bg-foreground-secondary/10'
const primaryButton = '!bg-foreground !text-background hover:!bg-foreground/90'

function ProviderHealth({ status }: Pick<StatusProps, 'status'>): React.JSX.Element {
  const label = status.busy
    ? 'Checking…'
    : !status.config.enabled
      ? 'Disabled'
      : status.available
        ? 'Available'
        : status.health === 'unavailable'
          ? 'Needs attention'
          : 'Not checked'
  return (
    <Badge
      variant="light"
      className={`!normal-case ${status.available ? '!bg-kanban-done/20' : status.health === 'unavailable' ? '!bg-danger/20' : '!bg-foreground-secondary/15'} !text-foreground`}
    >
      {label}
    </Badge>
  )
}

function ProviderHeader({ status }: Pick<StatusProps, 'status'>): React.JSX.Element {
  return (
    <Group justify="space-between" align="flex-start">
      <Stack gap={4}>
        <Title order={3} size="h4">
          {providerNames[status.id]}
        </Title>
        <Text size="xs" className="text-foreground-secondary">
          {status.version ? `v${status.version} · ` : ''}
          {status.models.length} models
          {(status.id === 'codex' || status.id === 'claude' || status.id === 'antigravity') &&
            status.authenticated !== null &&
            ` · ${status.authenticated ? 'Signed in' : 'Sign-in required'}`}
        </Text>
      </Stack>
      <ProviderHealth status={status} />
    </Group>
  )
}

function AllowanceStatus({ status }: Pick<StatusProps, 'status'>): React.JSX.Element {
  if (
    status.id !== 'codex' &&
    status.id !== 'claude' &&
    status.id !== 'antigravity' &&
    !status.allowance
  )
    return <></>
  const windows = usageWindows(status)
  return (
    <Stack gap="xs">
      <Text size="sm" fw={600}>
        Usage limits
      </Text>
      {windows.length ? (
        windows.map((window) => <UsageLimit key={window.name} {...window} />)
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
      {status.update && (
        <Text size="sm" className="break-all">
          Update command: {status.update.command}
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
    </Stack>
  )
}

function ProviderDisclosure({
  title,
  children
}: {
  title: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <details className="rounded-md border border-foreground-secondary/20 p-3">
      <summary className="cursor-pointer text-sm text-foreground-secondary">{title}</summary>
      <div className="pt-3">{children}</div>
    </details>
  )
}

const homeLabels = {
  codex: {
    label: 'Codex home',
    placeholder: 'Use default Codex home',
    description: 'Leave empty to use your normal Codex login and configuration.'
  },
  claude: {
    label: 'Claude Code configuration directory',
    placeholder: 'Use default Claude Code configuration',
    description: 'Leave empty to use your normal Claude Code login, settings, and skills.'
  },
  antigravity: {
    label: 'Antigravity home directory',
    placeholder: 'Use default Antigravity home',
    description: 'Leave empty to use your normal Antigravity Google sign-in, settings, and skills.'
  }
}

function ProviderLocation({ status, draft, setDraft, send }: ConfigProps): React.JSX.Element {
  if (status.id === 'ollama' || status.id === 'lmstudio') {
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
  const home = homeLabels[status.id]
  return (
    <Stack gap="xs">
      <TextInput
        spellCheck={false}
        label={home.label}
        placeholder={home.placeholder}
        description={home.description}
        value={draft.home}
        onChange={(event) => setDraft({ ...draft, home: event.currentTarget.value })}
      />
      <Button
        className={secondaryButton}
        size="xs"
        variant="default"
        disabled={status.busy}
        onClick={() => void send({ action: 'selectHome', id: status.id })}
      >
        Choose {home.label}
      </Button>
    </Stack>
  )
}

function ProviderEnabled({
  draft,
  setDraft
}: Pick<ConfigProps, 'draft' | 'setDraft'>): React.JSX.Element {
  return (
    <Switch
      label="Enabled"
      description="Allow this provider to be used in the app."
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
  )
}

function RuntimeConfig({ status, draft, setDraft, send }: ConfigProps): React.JSX.Element {
  return (
    <>
      <TextInput
        spellCheck={false}
        label="Executable path"
        placeholder="Auto-detect executable"
        description="Leave empty for automatic discovery. No shell commands or arguments."
        value={draft.executable}
        onChange={(event) => setDraft({ ...draft, executable: event.currentTarget.value })}
      />
      <Group>
        <Button
          variant="default"
          className={secondaryButton}
          size="xs"
          disabled={status.busy}
          onClick={() => void send({ action: 'selectExecutable', id: status.id })}
        >
          Choose executable
        </Button>
        <Button
          className={secondaryButton}
          size="xs"
          variant="default"
          disabled={status.busy}
          onClick={() => void send({ action: 'discover', id: status.id })}
        >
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
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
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
    </SimpleGrid>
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
      <Stack gap="md">
        <ProviderEnabled draft={draft} setDraft={setDraft} />
        <ModelConfig status={status} draft={draft} setDraft={setDraft} />
        <ProviderDisclosure title="Connection settings">
          <RuntimeConfig status={status} draft={draft} setDraft={setDraft} send={send} />
        </ProviderDisclosure>
        <Group justify="space-between" mt="xs">
          <Button
            className={primaryButton}
            type="submit"
            disabled={status.busy || JSON.stringify(draft) === JSON.stringify(status.config)}
          >
            Save settings
          </Button>
          <Button
            className={secondaryButton}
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
        </Group>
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
        Import an API key from a text file. It is encrypted on this device; the source file is
        unchanged.
      </Text>
      {!status.secureStorage && (
        <Text size="sm">OS credential storage is unavailable. Key import is disabled.</Text>
      )}
      <Group>
        <Button
          variant="default"
          className={secondaryButton}
          disabled={status.busy || !status.secureStorage}
          onClick={() => void send({ action: 'importCredential', id: status.id })}
        >
          Import API key
        </Button>
        <Button
          variant="default"
          className={secondaryButton}
          disabled={status.busy || !status.hasCredential}
          onClick={() => void send({ action: 'clearCredential', id: status.id })}
        >
          Remove saved key
        </Button>
      </Group>
    </Stack>
  )
}

function ProviderActions({ status, send }: StatusProps): React.JSX.Element {
  return (
    <Group gap="xs">
      <Button
        className={secondaryButton}
        size="xs"
        leftSection={<ArrowClockwiseIcon size={15} aria-hidden />}
        disabled={!status.config.enabled || status.busy}
        onClick={() => void send({ action: 'refresh', id: status.id })}
      >
        {status.busy ? 'Checking…' : 'Refresh status and models'}
      </Button>
      <Button
        className={secondaryButton}
        size="xs"
        leftSection={<PlayIcon size={15} aria-hidden />}
        disabled={!status.config.enabled || status.busy}
        onClick={() => void send({ action: 'start', id: status.id })}
      >
        Start / connect
      </Button>
      <Button
        className={secondaryButton}
        size="xs"
        leftSection={<StopIcon size={15} aria-hidden />}
        disabled={!status.busy && !status.running && status.connection === 'stopped'}
        onClick={() => void send({ action: 'stop', id: status.id })}
      >
        {status.busy ? 'Cancel' : status.connection === 'external' ? 'Disconnect' : 'Stop'}
      </Button>
      {(status.id === 'codex' || status.id === 'claude' || status.id === 'antigravity') && (
        <Button
          className={`${secondaryButton} disabled:!opacity-50`}
          size="xs"
          leftSection={<ArrowCircleUpIcon size={15} aria-hidden />}
          disabled={!status.update || status.busy}
          onClick={() => void send({ action: 'update', id: status.id })}
        >
          {status.update ? `Update to v${status.update.latest}` : 'Up to date'}
        </Button>
      )}
    </Group>
  )
}

function ProviderDetails({ status, send }: StatusProps): React.JSX.Element {
  return (
    <Stack gap="sm">
      <ProviderDisclosure title="Connection details">
        <ProviderDiagnostics status={status} />
      </ProviderDisclosure>
      {status.id === 'codex' && (
        <ProviderDisclosure title="API key & authentication">
          <CredentialControls status={status} send={send} />
        </ProviderDisclosure>
      )}
    </Stack>
  )
}

function ProviderCard({ status, send }: StatusProps): React.JSX.Element {
  return (
    <Card
      withBorder
      padding="lg"
      className="provider-settings !border-foreground-secondary/20 !bg-background-secondary"
    >
      <Stack gap="lg">
        <ProviderHeader status={status} />
        <AllowanceStatus status={status} />
        {status.health === 'unavailable' && status.lastFailure && (
          <Text
            role="alert"
            size="sm"
            className="rounded-md border border-danger/40 bg-danger/10 p-3 text-foreground"
          >
            {status.lastFailure.message}
          </Text>
        )}
        <ProviderActions status={status} send={send} />
        <ProviderConfigForm key={JSON.stringify(status.config)} status={status} send={send} />
        <ProviderDetails status={status} send={send} />
      </Stack>
    </Card>
  )
}

function ProviderTabs({
  statuses,
  send
}: {
  statuses: ProviderStatus[]
  send: SendRequest
}): React.JSX.Element {
  const [selected, setSelected] = useState<string | null>('codex')
  const current = statuses.some(({ id }) => id === selected) ? selected : (statuses[0]?.id ?? null)
  if (!statuses.length)
    return (
      <Text size="sm" className="text-foreground-secondary">
        No providers match this search.
      </Text>
    )
  return (
    <Tabs
      value={current}
      onChange={setSelected}
      variant="pills"
      classNames={{ tab: '!text-foreground data-[active]:!bg-foreground-secondary/20' }}
    >
      <Tabs.List mb="md">
        {statuses.map((status) => (
          <Tabs.Tab key={status.id} value={status.id}>
            {providerNames[status.id]}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {statuses.map((status) => (
        <Tabs.Panel key={status.id} value={status.id}>
          <ProviderCard status={status} send={send} />
        </Tabs.Panel>
      ))}
    </Tabs>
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
      <ProviderTabs
        statuses={statuses.filter(
          (status) =>
            !search ||
            `providers ${providerNames[status.id]} enabled executable path home port default model reasoning effort`
              .toLowerCase()
              .includes(search.toLowerCase())
        )}
        send={send}
      />
    </Stack>
  )
}

function ProviderSettingsContent({
  onClose,
  initialTab
}: {
  onClose: () => void
  initialTab: 'general' | 'diagnostics'
}): React.JSX.Element {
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
      initialTab={initialTab}
      onClose={onClose}
      search={search}
      onSearch={setSearch}
      providers={<ProviderCards statuses={statuses} error={error} search={search} send={send} />}
      updates={<UpdatesContent statuses={statuses} send={send} />}
    />
  )
}

interface SettingsDialog {
  opened: boolean
  section: 'general' | 'diagnostics'
  open: () => void
  close: () => void
}

function useSettingsDialog(compact: boolean): SettingsDialog {
  const [opened, setOpened] = useState(false)
  const [section, setSection] = useState<'general' | 'diagnostics'>('general')
  const open = (): void => setOpened(true)
  useWorkbenchCommands(
    [
      { id: 'file.settings', run: open },
      { id: 'view.appearance', run: open }
    ],
    compact
  )
  useEffect(() => {
    const open = (): void => setOpened(true)
    window.addEventListener('open-provider-settings', open)
    const diagnostics = (): void => {
      setSection('diagnostics')
      setOpened(true)
    }
    window.addEventListener('open-diagnostics-settings', diagnostics)
    return () => {
      window.removeEventListener('open-provider-settings', open)
      window.removeEventListener('open-diagnostics-settings', diagnostics)
    }
  }, [])
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === ','
      ) {
        event.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return {
    opened,
    section,
    open,
    close: () => {
      setOpened(false)
      setSection('general')
    }
  }
}

function SettingsTrigger({
  compact,
  opened,
  onOpen
}: {
  compact: boolean
  opened: boolean
  onOpen: () => void
}): React.JSX.Element {
  return compact ? (
    <Tooltip label="Settings">
      <ActionIcon
        aria-label="Settings"
        aria-pressed={opened}
        className="sidebar-button"
        onClick={onOpen}
        size="lg"
        variant="subtle"
      >
        <GearIcon aria-hidden size={20} />
      </ActionIcon>
    </Tooltip>
  ) : (
    <Group justify="flex-end" mb="md">
      <Button
        variant="default"
        className="!bg-background-secondary !text-foreground !border-foreground-secondary/30"
        leftSection={<GearIcon aria-hidden size={18} />}
        onClick={onOpen}
      >
        Settings
      </Button>
    </Group>
  )
}

export default function ProviderSettings({
  compact = false
}: {
  compact?: boolean
}): React.JSX.Element {
  const dialog = useSettingsDialog(compact)
  return (
    <>
      <SettingsTrigger compact={compact} opened={dialog.opened} onOpen={dialog.open} />
      {dialog.opened && (
        <ProviderSettingsContent initialTab={dialog.section} onClose={dialog.close} />
      )}
    </>
  )
}
