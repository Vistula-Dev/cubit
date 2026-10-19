import { useOpenConversation } from './conversationNavigationContext'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useId, useState } from 'react'
import type { ConversationModelTarget } from '../../../shared/conversations'
import { isPlanningTargetAvailable } from '../../../shared/planning'
import { useModelTargets } from '../utils/useModelTargets'
import { useSettings } from '../utils/useSettings'
import { ModelTargetSelect } from './ModelTargetSelect'

interface StartImplementationModalProps {
  conversationId: string
  proposalId: string
  onClose: () => void
}

function useImplementationSelection({
  conversationId,
  proposalId,
  onClose,
  setBusy,
  busy
}: StartImplementationModalProps & {
  busy: boolean
  setBusy: (busy: boolean) => void
}): {
  id: string
  targets: ReturnType<typeof useModelTargets>
  target: ConversationModelTarget | null
  setSelected: (target: ConversationModelTarget) => void
  error: string | null
  start: () => Promise<void>
} {
  const openConversation = useOpenConversation()
  const id = useId()
  const targets = useModelTargets()
  const { reply } = useSettings()
  const [selected, setSelected] = useState<ConversationModelTarget | null>(null)
  const [error, setError] = useState<string | null>(null)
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
    if (!target || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await window.api.conversations.request({
        action: 'acceptPlanning',
        conversationId,
        proposalId,
        target
      })
      if (!result.ok) throw new Error(result.error)
      onClose()
      if (result.conversation) openConversation(result.conversation)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Implementation could not start.')
    } finally {
      setBusy(false)
    }
  }
  return { id, targets, target, setSelected, error, start }
}

function ImplementationStartActions({
  busy,
  valid,
  onClose,
  start
}: {
  busy: boolean
  valid: boolean
  onClose: () => void
  start: () => Promise<void>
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
        onClick={() => void start()}
      >
        Accept plan and implement
      </Button>
    </Group>
  )
}

function ImplementationSelection(
  props: StartImplementationModalProps & { busy: boolean; setBusy: (busy: boolean) => void }
): React.JSX.Element {
  const { id, targets, target, setSelected, error, start } = useImplementationSelection(props)
  return (
    <Stack>
      <Text>
        Select the model for implementation. Confirming accepts this plan and starts implementation.
      </Text>
      <ModelTargetSelect
        id={id}
        active={props.busy}
        disabled={props.busy}
        selected={target}
        targets={targets}
        onSelect={setSelected}
      />
      {error && (
        <Text role="alert" className="text-danger">
          {error}
        </Text>
      )}
      <ImplementationStartActions
        busy={props.busy}
        valid={isPlanningTargetAvailable(target, targets)}
        onClose={props.onClose}
        start={start}
      />
    </Stack>
  )
}

export function StartImplementationModal(props: StartImplementationModalProps): React.JSX.Element {
  const [busy, setBusy] = useState(false)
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
      <ImplementationSelection {...props} busy={busy} setBusy={setBusy} />
    </Modal>
  )
}
