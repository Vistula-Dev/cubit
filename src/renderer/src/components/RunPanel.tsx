import { Button, Group, Select, Stack, Text, TextInput, Title } from '@mantine/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ProviderStatus } from '../../../shared/providers'
import type { RunEvent, RunStartRequest } from '../../../shared/runs'

interface RunPanelProps {
  cwd?: string
  outputFormat?: RunStartRequest['outputFormat']
  prompt: string
  sandbox?: RunStartRequest['sandbox']
  startLabel?: string
  title?: string
}

type RunState = 'idle' | 'starting' | 'running' | 'completed' | 'interrupted' | 'failed'

export function RunPanel({
  cwd,
  outputFormat,
  prompt,
  sandbox,
  startLabel = 'Run task',
  title = 'Run with a local model'
}: RunPanelProps): React.JSX.Element {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [provider, setProvider] = useState<'ollama' | 'lmstudio' | null>(null)
  const [model, setModel] = useState<string | null>(null)
  const [projectDirectory, setProjectDirectory] = useState('')
  const [selectedSandbox, setSelectedSandbox] =
    useState<RunStartRequest['sandbox']>('workspace-write')
  const [approvalPolicy, setApprovalPolicy] = useState<RunStartRequest['approvalPolicy']>('never')
  const [runId, setRunId] = useState<string | null>(null)
  const runIdRef = useRef<string | null>(null)
  const [runState, setRunState] = useState<RunState>('idle')
  const [output, setOutput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const selectedProvider = statuses.find(({ id }) => id === provider)
  const providerOptions = useMemo(
    () =>
      statuses
        .filter(({ id, config }) => id !== 'codex' && config.enabled)
        .map(({ id }) => ({ value: id, label: id === 'ollama' ? 'Ollama' : 'LM Studio' })),
    [statuses]
  )

  useEffect(() => {
    void window.api.providers.request({ action: 'status' }).then(({ statuses }) => {
      setStatuses(statuses)
    })
  }, [])
  useEffect(
    () =>
      window.api.runs.onEvent((event: RunEvent) => {
        if (event.runId !== runIdRef.current) return
        if (event.type === 'started') setRunState('running')
        else {
          setRunState(event.type)
          if (event.type === 'failed') setError(event.message)
          if (event.type === 'completed' && event.output) setOutput(event.output)
        }
      }),
    []
  )

  const start = async (): Promise<void> => {
    const runDirectory = cwd ?? projectDirectory
    if (!provider || !model || !runDirectory.trim() || !prompt.trim()) {
      setError('Choose a provider, model, project directory, and provide a task description.')
      return
    }
    const id = crypto.randomUUID()
    runIdRef.current = id
    setRunId(id)
    setRunState('starting')
    setOutput('')
    setError(null)
    try {
      const reply = await window.api.runs.request({
        action: 'start',
        runId: id,
        provider,
        model,
        cwd: runDirectory.trim(),
        sandbox: sandbox ?? selectedSandbox,
        approvalPolicy,
        prompt,
        ...(outputFormat ? { outputFormat } : {})
      })
      if (reply.accepted) return
      setRunState('failed')
      setError(reply.error)
    } catch {
      setRunState('failed')
      setError('Run controls are unavailable. Open this application in Electron.')
    }
  }

  const active = runState === 'starting' || runState === 'running'
  return (
    <Stack className="border-t border-foreground-secondary pt-4" gap="xs">
      <Title order={3}>{title}</Title>
      <Select
        label="Provider"
        data={providerOptions}
        value={provider}
        onChange={(value) => {
          setProvider(value as typeof provider)
          setModel(null)
        }}
      />
      <Select
        searchable
        label="Model"
        disabled={!provider}
        data={selectedProvider?.models.map(({ id, name }) => ({ value: id, label: name })) ?? []}
        value={model}
        onChange={setModel}
      />
      <TextInput
        label="Project directory"
        description="Absolute path used as the Codex working directory."
        disabled={Boolean(cwd)}
        value={cwd ?? projectDirectory}
        onChange={(event) => setProjectDirectory(event.currentTarget.value)}
      />
      <Group grow>
        <Select
          label="Sandbox"
          data={[
            { value: 'workspace-write', label: 'Workspace write' },
            { value: 'read-only', label: 'Read only' }
          ]}
          disabled={Boolean(sandbox)}
          value={sandbox ?? selectedSandbox}
          onChange={(value) => value && setSelectedSandbox(value as RunStartRequest['sandbox'])}
        />
        <Select
          label="Approvals"
          data={[
            { value: 'never', label: 'Never' },
            { value: 'on-request', label: 'On request (denied until UI support)' }
          ]}
          value={approvalPolicy}
          onChange={(value) =>
            value && setApprovalPolicy(value as RunStartRequest['approvalPolicy'])
          }
        />
      </Group>
      <Group>
        <Button disabled={active} onClick={() => void start()} type="button">
          {runState === 'starting' ? 'Starting…' : startLabel}
        </Button>
        <Button
          disabled={!active || !runId}
          onClick={() => runId && void window.api.runs.request({ action: 'cancel', runId })}
          type="button"
          variant="default"
        >
          Cancel
        </Button>
        <Text aria-live="polite" size="sm">
          {runState}
        </Text>
      </Group>
      {error && (
        <Text className="whitespace-pre-wrap text-danger" role="alert">
          {error}
        </Text>
      )}
      {output && (
        <Text className="whitespace-pre-wrap" component="pre" size="sm">
          {output}
        </Text>
      )}
    </Stack>
  )
}
