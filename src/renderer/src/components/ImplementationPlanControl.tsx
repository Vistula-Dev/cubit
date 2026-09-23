import { Button, Group, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { ModelTargetSelect } from './ModelTargetSelect'
import type { ConversationModelTarget, AvailableModelTarget } from '../../../shared/conversations'
import type { ImplementationPlanRunSnapshot } from '../../../shared/agentRuns'
import { providerNames, type ProviderStatus } from '../../../shared/providers'

interface ImplementationPlanControlProps {
  activeRun: ImplementationPlanRunSnapshot | null
  anotherRunActive: boolean
  hasRepository: boolean
  onCancel: (runId: string) => void
  onGenerate: (target: ConversationModelTarget) => Promise<string | null>
  preferredTarget?: ConversationModelTarget | null
}

interface ModelTargetControls {
  loading: boolean
  select: (target: ConversationModelTarget) => void
  selected: ConversationModelTarget | null
  targets: AvailableModelTarget[]
}

function availableTargets(statuses: readonly ProviderStatus[]): AvailableModelTarget[] {
  return statuses.flatMap((status) =>
    status.available
      ? status.models.map((model) => ({
          providerId: status.id,
          modelId: model.id,
          name: `${model.name} · ${providerNames[status.id]}`,
          efforts: model.efforts,
          defaultEffort: model.defaultEffort
        }))
      : []
  )
}

function useModelTargetControls(
  preferredTarget?: ConversationModelTarget | null
): ModelTargetControls {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [selected, setSelected] = useState<ConversationModelTarget | null>(null)
  const [loading, setLoading] = useState(true)
  const targets = availableTargets(statuses)

  useEffect(() => {
    let current = true
    void window.api.providers
      .request({ action: 'status' })
      .then(({ statuses: nextStatuses }) => {
        if (!current) return
        setStatuses(nextStatuses)
        const nextTargets = availableTargets(nextStatuses)
        const preferred = nextTargets.find(
          (target) =>
            target.providerId === preferredTarget?.providerId &&
            target.modelId === preferredTarget.modelId &&
            (!preferredTarget.effort || target.efforts?.includes(preferredTarget.effort))
        )
        const saved = nextTargets.find(
          (target) =>
            nextStatuses.find(({ id }) => id === target.providerId)?.config.model === target.modelId
        )
        const target = preferred ?? saved ?? nextTargets[0]
        if (target)
          setSelected(
            preferred
              ? preferredTarget!
              : {
                  providerId: target.providerId,
                  modelId: target.modelId,
                  effort: target.defaultEffort
                }
          )
        setLoading(false)
      })
      .catch(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [preferredTarget?.effort, preferredTarget?.modelId, preferredTarget?.providerId])

  return {
    loading,
    select: setSelected,
    selected,
    targets
  }
}

export function ImplementationPlanControl({
  activeRun,
  anotherRunActive,
  hasRepository,
  onCancel,
  onGenerate,
  preferredTarget
}: ImplementationPlanControlProps): React.JSX.Element {
  const controls = useModelTargetControls(preferredTarget)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const running = activeRun?.status === 'running'
  const selected = controls.selected
  const ready = Boolean(
    selected &&
    controls.targets.some(
      (target) => target.providerId === selected.providerId && target.modelId === selected.modelId
    )
  )

  return (
    <Stack className="border-t border-foreground-secondary pt-4" gap="xs">
      <Text fw={600}>Implementation plan</Text>
      <ModelTargetSelect
        active={running || starting}
        disabled={false}
        id="implementation-plan-model-target"
        onSelect={controls.select}
        selected={controls.selected}
        targets={controls.targets}
      />
      {!controls.loading && !controls.targets.length && (
        <Text c="dimmed" size="sm">
          Start or refresh a provider with an available model.
        </Text>
      )}
      {!hasRepository && (
        <Text c="dimmed" size="sm">
          Add a repository to this project before generating a plan.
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
            if (!controls.selected) return
            setError(null)
            setStarting(true)
            void onGenerate(controls.selected).then((message) => {
              setError(message)
              setStarting(false)
            })
          }}
          type="button"
        >
          {starting ? 'Starting…' : 'Generate implementation plan'}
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
