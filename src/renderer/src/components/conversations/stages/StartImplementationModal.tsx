import { useConversationAction, type ConversationActionState } from '../useConversationAction'
import { StartStageActions } from './StartStageActions'
import { useOpenConversation } from '../conversationNavigationContext'
import { Modal, Stack, Text } from '@mantine/core'
import { useId, useState } from 'react'
import type { ConversationModelTarget } from '../../../../../shared/conversations'
import { isPlanningTargetAvailable } from '../../../../../shared/planning'
import { useModelTargets } from '../../modelTargets/useModelTargets'
import { useSettings } from '../../settings/useSettings'
import { ModelTargetSelect } from '../../modelTargets/ModelTargetSelect'

interface StartImplementationModalProps {
  conversationId: string
  proposalId: string
  onClose: () => void
}

interface ImplementationSelectionProps extends StartImplementationModalProps {
  action: ConversationActionState
}

function useImplementationSelection({
  conversationId,
  proposalId,
  onClose,
  action
}: ImplementationSelectionProps): {
  id: string
  targets: ReturnType<typeof useModelTargets>
  target: ConversationModelTarget | null
  setSelected: (target: ConversationModelTarget) => void
  start: () => Promise<void>
} {
  const openConversation = useOpenConversation()
  const id = useId()
  const targets = useModelTargets()
  const { reply } = useSettings()
  const [selected, setSelected] = useState<ConversationModelTarget | null>(null)
  const fallback = targets[0]
  const target =
    selected ??
    reply.settings['implementation.target'] ??
    (fallback
      ? {
          providerId: fallback.providerId,
          modelId: fallback.modelId,
          effort: fallback.defaultEffort
        }
      : null)
  const start = async (): Promise<void> => {
    if (!target || action.busy) return
    const reply = await action.run({ action: 'acceptPlanning', conversationId, proposalId, target })
    if (!reply) return
    onClose()
    if (reply.conversation) openConversation(reply.conversation)
  }
  return { id, targets, target, setSelected, start }
}

function ImplementationSelection(props: ImplementationSelectionProps): React.JSX.Element {
  const { busy, error } = props.action
  const { id, targets, target, setSelected, start } = useImplementationSelection(props)
  return (
    <Stack>
      <Text>
        Select the model for implementation. Confirming accepts this plan and starts implementation.
      </Text>
      <ModelTargetSelect
        id={id}
        active={busy}
        disabled={busy}
        selected={target}
        targets={targets}
        onSelect={setSelected}
      />
      <StartStageActions
        label="Accept plan and implement"
        error={error}
        busy={busy}
        valid={isPlanningTargetAvailable(target, targets)}
        onClose={props.onClose}
        onConfirm={() => void start()}
      />
    </Stack>
  )
}

export function StartImplementationModal(props: StartImplementationModalProps): React.JSX.Element {
  const action = useConversationAction()
  const { busy } = action
  return (
    <Modal
      opened
      onClose={() => {
        if (!busy) props.onClose()
      }}
      title="Start implementation"
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
      withCloseButton={!busy}
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <ImplementationSelection {...props} action={action} />
    </Modal>
  )
}
