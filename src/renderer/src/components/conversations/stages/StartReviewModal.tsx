import type { ConversationModelTarget } from '../../../../../shared/modelTargets'
import { StartStageActions } from './StartStageActions'
import { Modal, Stack, Text } from '@mantine/core'
import { useId, useState } from 'react'
import { isPlanningTargetAvailable } from '../../../../../shared/workItems/planning'
import { useModelTargets } from '../../modelTargets/useModelTargets'
import { useSettings } from '../../workbench/useSettings'
import { ModelTargetSelect } from '../../modelTargets/ModelTargetSelect'

interface StartReviewModalProps {
  initialTarget: ConversationModelTarget | null
  busy: boolean
  error: string | null
  onClose: () => void
  onConfirm: (target: ConversationModelTarget) => Promise<void>
}

function ReviewSelection({
  initialTarget,
  busy,
  error,
  onClose,
  onConfirm
}: StartReviewModalProps): React.JSX.Element {
  const id = useId()
  const targets = useModelTargets()
  const { reply } = useSettings()
  const [selected, setSelected] = useState(reply.settings['review.target'] ?? initialTarget)
  return (
    <Stack>
      <Text>
        Confirm the model for Review. Accepting commits the implementation, runs automated checks,
        and starts compliance and fulfillment checks.
      </Text>
      <ModelTargetSelect
        id={id}
        active={busy}
        disabled={busy}
        selected={selected}
        targets={targets}
        onSelect={setSelected}
      />
      <StartStageActions
        label="Accept and review"
        error={error}
        busy={busy}
        valid={isPlanningTargetAvailable(selected, targets)}
        onClose={onClose}
        onConfirm={() => {
          if (selected) void onConfirm(selected)
        }}
      />
    </Stack>
  )
}

export function StartReviewModal(props: StartReviewModalProps): React.JSX.Element {
  return (
    <Modal
      opened
      onClose={() => {
        if (!props.busy) props.onClose()
      }}
      title="Start review"
      closeOnEscape={!props.busy}
      closeOnClickOutside={!props.busy}
      withCloseButton={!props.busy}
    >
      <ReviewSelection {...props} />
    </Modal>
  )
}
