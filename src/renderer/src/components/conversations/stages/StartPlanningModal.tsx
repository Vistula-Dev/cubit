import { StartStageActions } from './StartStageActions'
import { isPlanningTargetAvailable } from '../../../../../shared/workItems/planning'
import { Modal, Stack } from '@mantine/core'
import { useState } from 'react'
import { usePlanningStart, type PlanningStartControls } from './usePlanningStart'
import { useSettings } from '../../workbench/useSettings'
import { useModelTargets } from '../../modelTargets/useModelTargets'
import { useDefaultModelTarget } from '../../modelTargets/useProviderStatuses'
import { PlanningModelFields, type PlanningTargets } from './PlanningModelFields'

function usePlanningSelection(): {
  values: PlanningTargets
  targets: ReturnType<typeof useModelTargets>
  setValues: React.Dispatch<React.SetStateAction<Partial<PlanningTargets>>>
} {
  const { reply } = useSettings()
  const targets = useModelTargets()
  const [edits, setValues] = useState<Partial<PlanningTargets>>({})
  const fallback = useDefaultModelTarget()
  const values: PlanningTargets = {
    estimateTarget: edits.estimateTarget ?? reply.settings['planning.estimateTarget'] ?? fallback,
    planningTarget: edits.planningTarget ?? reply.settings['planning.planningTarget'] ?? fallback
  }
  return { values, targets, setValues }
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
      <StartStageActions
        label="Start planning"
        error={error}
        busy={busy}
        valid={valid}
        onClose={onClose}
        onConfirm={() => {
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
