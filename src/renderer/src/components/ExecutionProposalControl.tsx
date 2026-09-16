import { Button, Group, Select, Stack, Text } from '@mantine/core'
import { getDefaultLocalModelSelection, type LocalModelSelection } from '@renderer/models/agentRuns'
import { useEffect, useState } from 'react'
import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns'
import type { ProviderStatus } from '../../../shared/providers'

interface ExecutionProposalControlProps {
  activeRun: ExecutionProposalRunSnapshot | null
  anotherRunActive: boolean
  hasRepository: boolean
  onCancel: (runId: string) => void
  onGenerate: (provider: 'ollama' | 'lmstudio', model: string) => Promise<string | null>
}

interface LocalModelControls extends LocalModelSelection {
  loading: boolean
  statuses: ProviderStatus[]
  selectModel: (model: string | null) => void
  selectProvider: (provider: string | null) => void
}

interface ProviderModelFieldsProps {
  controls: LocalModelControls
}

function useLocalModelControls(): LocalModelControls {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [provider, setProvider] = useState<LocalModelSelection['provider']>('ollama')
  const [model, setModel] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let current = true
    void window.api.providers
      .request({ action: 'status' })
      .then(({ statuses: nextStatuses }) => {
        if (!current) return
        const selection = getDefaultLocalModelSelection(nextStatuses)
        setStatuses(nextStatuses)
        if (selection) {
          setProvider(selection.provider)
          setModel(selection.model)
        }
        setLoading(false)
      })
      .catch(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [])

  return {
    loading,
    model,
    provider,
    statuses,
    selectModel: setModel,
    selectProvider: (value) => {
      if (value !== 'ollama' && value !== 'lmstudio') return
      setProvider(value)
      setModel(statuses.find(({ id }) => id === value)?.config.model || null)
    }
  }
}

function ProviderModelFields({ controls }: ProviderModelFieldsProps): React.JSX.Element {
  const status = controls.statuses.find(({ id }) => id === controls.provider)
  const models = status?.models ?? []
  const savedModel = status?.config.model
  const modelOptions = [
    ...(savedModel && !models.some(({ id }) => id === savedModel)
      ? [{ value: savedModel, label: `${savedModel} (saved default)` }]
      : []),
    ...models.map(({ id, name }) => ({ value: id, label: name }))
  ]
  return (
    <Group grow>
      <Select
        data={controls.statuses
          .filter(({ id }) => id !== 'codex')
          .map(({ config, id }) => ({
            value: id,
            label: id === 'ollama' ? 'Ollama' : 'LM Studio',
            disabled: !config.enabled
          }))}
        label="Provider"
        onChange={controls.selectProvider}
        value={controls.provider}
      />
      <Select
        data={modelOptions}
        disabled={!status?.config.enabled}
        label="Model"
        onChange={controls.selectModel}
        searchable
        value={controls.model}
      />
    </Group>
  )
}

export function ExecutionProposalControl({
  activeRun,
  anotherRunActive,
  hasRepository,
  onCancel,
  onGenerate
}: ExecutionProposalControlProps): React.JSX.Element {
  const controls = useLocalModelControls()
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const running = activeRun?.status === 'running'
  const status = controls.statuses.find(({ id }) => id === controls.provider)
  const modelAvailable = status?.models.some(({ id }) => id === controls.model) ?? false
  const ready = Boolean(status?.available && controls.model && modelAvailable)
  const availabilityMessage = controls.loading
    ? null
    : !status?.config.enabled
      ? 'Enable the selected provider in Provider Settings.'
      : !controls.model
        ? 'Choose a model.'
        : !status.available || !modelAvailable
          ? 'Refresh the selected provider so its model catalog and health are current.'
          : null

  return (
    <Stack className="border-t border-foreground-secondary pt-4" gap="xs">
      <Text fw={600}>Execution proposal</Text>
      <ProviderModelFields controls={controls} />
      {availabilityMessage && (
        <Text c="dimmed" size="sm">
          {availabilityMessage}
        </Text>
      )}
      {!hasRepository && (
        <Text c="dimmed" size="sm">
          Add a repository to this project before generating a proposal.
        </Text>
      )}
      {anotherRunActive && !running && (
        <Text c="dimmed" size="sm">
          Another Agent Run is active.
        </Text>
      )}
      <Group>
        <Button
          disabled={!ready || !hasRepository || starting || running || anotherRunActive}
          onClick={() => {
            if (!controls.model) return
            setError(null)
            setStarting(true)
            void onGenerate(controls.provider, controls.model).then((message) => {
              setError(message)
              setStarting(false)
            })
          }}
          type="button"
        >
          {starting ? 'Starting…' : 'Generate execution proposal'}
        </Button>
        <Button
          disabled={!running}
          onClick={() => activeRun && onCancel(activeRun.runId)}
          type="button"
          variant="default"
        >
          Cancel
        </Button>
      </Group>
      {error && (
        <Text className="text-danger" role="alert" size="sm">
          {error}
        </Text>
      )}
    </Stack>
  )
}
