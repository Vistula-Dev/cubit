import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useId, useState } from 'react'
import type { ConversationModelTarget } from '../../../shared/conversations'
import { isPlanningTargetAvailable } from '../../../shared/planning'
import { useModelTargets } from '../utils/useModelTargets'
import { useSettings } from '../utils/useSettings'
import { ModelTargetSelect } from './ModelTargetSelect'

interface StartReviewModalProps {
  initialTarget: ConversationModelTarget | null
  busy: boolean
  error: string | null
  onClose: () => void
  onConfirm: (target: ConversationModelTarget) => Promise<void>
}

function ReviewStartButtons({
  busy,
  valid,
  onClose,
  onConfirm
}: {
  busy: boolean
  valid: boolean
  onClose: () => void
  onConfirm: () => void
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
        onClick={onConfirm}
      >
        Accept and review
      </Button>
    </Group>
  )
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
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
      <ReviewStartButtons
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
