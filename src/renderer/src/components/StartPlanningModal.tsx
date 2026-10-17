import { isPlanningTargetAvailable } from '../../../shared/planning'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { usePlanningStart, type PlanningStartControls } from '../utils/usePlanningStart'
import { useSettings } from '../utils/useSettings'
import { useModelTargets } from '../utils/useModelTargets'
import { PlanningModelFields, type PlanningTargets } from './PlanningModelFields'

function usePlanningSelection(): {
  values: PlanningTargets
  targets: ReturnType<typeof useModelTargets>
  setValues: React.Dispatch<React.SetStateAction<Partial<PlanningTargets>>>
} {
  const { reply } = useSettings()
  const targets = useModelTargets()
  const [edits, setValues] = useState<Partial<PlanningTargets>>({})
  const provider = reply.settings['conversation.defaultProvider']
  const config = reply.settings.providers[provider]
  const available = targets.filter((target) => target.providerId === provider)
  const model = available.find((target) => target.modelId === config.model) ?? available[0]
  const fallback = model
    ? {
        providerId: model.providerId,
        modelId: model.modelId,
        effort:
          config.effort && model.efforts?.includes(config.effort)
            ? config.effort
            : model.defaultEffort
      }
    : null
  const values: PlanningTargets = {
    estimateTarget: edits.estimateTarget ?? reply.settings['planning.estimateTarget'] ?? fallback,
    planningTarget: edits.planningTarget ?? reply.settings['planning.planningTarget'] ?? fallback
  }
  return { values, targets, setValues }
}

function PlanningStartActions({
  busy,
  valid,
  onClose,
  onStart
}: {
  busy: boolean
  valid: boolean
  onClose: () => void
  onStart: () => void
}): React.JSX.Element {
  return (
    <Group justify="flex-end">
      <Button
        className="!bg-background-secondary !text-foreground"
        disabled={busy}
        onClick={onClose}
      >
        Cancel
      </Button>
      <Button
        className="!bg-foreground !text-background"
        loading={busy}
        disabled={busy || !valid}
        onClick={onStart}
      >
        Start planning
      </Button>
    </Group>
  )
}

function PlanningStartBody({
  selection,
  controls,
  onClose
}: {
  selection: ReturnType<typeof usePlanningSelection>
  controls: PlanningStartControls
  onClose: () => void
}): React.JSX.Element {
  const { values, targets, setValues } = selection
  const { busy, error, start } = controls
  const valid =
    isPlanningTargetAvailable(values.estimateTarget, targets) &&
    isPlanningTargetAvailable(values.planningTarget, targets)
  return (
    <Stack>
      <PlanningModelFields
        values={values}
        targets={targets}
        disabled={busy}
        onChange={(key, target) => setValues((current) => ({ ...current, [key]: target }))}
      />
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
      <PlanningStartActions
        busy={busy}
        valid={valid}
        onClose={onClose}
        onStart={() => {
          if (values.estimateTarget && values.planningTarget)
            void start(values.estimateTarget, values.planningTarget)
        }}
      />
    </Stack>
  )
}

export function StartPlanningModal({
  workItemId,
  onClose,
  onStarted
}: {
  workItemId: string
  onClose: () => void
  onStarted: (id: string) => void
}): React.JSX.Element {
  const selection = usePlanningSelection()
  const controls = usePlanningStart(workItemId, onStarted)
  return (
    <Modal
      opened
      onClose={() => {
        if (!controls.busy) onClose()
      }}
      title="Start planning"
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <PlanningStartBody selection={selection} controls={controls} onClose={onClose} />
    </Modal>
  )
}
