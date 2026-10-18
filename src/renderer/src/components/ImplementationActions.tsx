import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitDiffIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { isConversationTurnActive, type Conversation } from '../../../shared/conversations'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetryConversationButton } from './ImplementationPlans'

interface ImplementationActionsProps {
  conversation: Conversation
  onOpenDiff: (diff: string) => void
  modelBlocked: boolean
}

function useImplementationActions(conversation: Conversation): {
  active: boolean
  busy: boolean
  error: string | null
  changes: { diff: string; hasChanges: boolean } | null
  action: (action: 'finishImplementation' | 'resumeImplementation') => Promise<void>
} {
  const active = isConversationTurnActive(conversation.turns.at(-1))
  const [changes, setChanges] = useState<{ diff: string; hasChanges: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let disposed = false
    const refresh = async (): Promise<void> => {
      const reply = await window.api.conversations.request({
        action: 'implementationChanges',
        conversationId: conversation.id
      })
      if (disposed) return
      if (reply.ok) {
        setChanges({ diff: reply.diff ?? '', hasChanges: reply.hasChanges ?? false })
        setError(null)
      } else {
        setChanges(null)
        setError(reply.error)
      }
    }
    void refresh().catch((cause: unknown) => {
      if (!disposed) {
        setChanges(null)
        setError(cause instanceof Error ? cause.message : 'Changes unavailable.')
      }
    })
    const timer = setInterval(() => void refresh().catch(() => undefined), 3000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [conversation.id, active])
  const action = async (action: 'finishImplementation' | 'resumeImplementation'): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action,
        conversationId: conversation.id
      })
      if (!reply.ok) throw new Error(reply.error)
      setChanges(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Implementation action failed.')
    } finally {
      setBusy(false)
    }
  }
  return { active, busy, error, changes, action }
}

function ImplementationButtons({
  onOpenDiff,
  controls
}: Pick<ImplementationActionsProps, 'onOpenDiff'> & {
  controls: ReturnType<typeof useImplementationActions>
}): React.JSX.Element {
  const { active, busy, changes, action } = controls
  return (
    <ConversationActionGroup label="Implementation actions">
      <Button
        radius="xl"
        className="!bg-background-secondary !text-foreground hover:!bg-foreground/10"
        leftSection={<GitDiffIcon aria-hidden />}
        disabled={!changes?.diff}
        onClick={() => onOpenDiff(changes?.diff ?? '')}
      >
        View all changes
      </Button>
      <Button
        radius="xl"
        className="!bg-foreground !text-background"
        rightSection={<ArrowRightIcon aria-hidden size={16} />}
        loading={busy}
        disabled={active || busy || !changes?.hasChanges}
        onClick={() => void action('finishImplementation')}
      >
        Accept implementation
      </Button>
    </ConversationActionGroup>
  )
}

export function ImplementationActions(props: ImplementationActionsProps): React.JSX.Element {
  const controls = useImplementationActions(props.conversation)
  return (
    <Stack align="center" gap="xs" className="py-2">
      <ImplementationButtons {...props} controls={controls} />
      {!controls.active &&
        !props.modelBlocked &&
        controls.changes &&
        ['failed', 'interrupted'].includes(props.conversation.turns.at(-1)?.status ?? '') && (
          <RetryConversationButton
            label="Retry"
            disabled={controls.busy}
            retry={() => controls.action('resumeImplementation')}
          />
        )}
      {controls.error && (
        <Text role="alert" className="text-danger">
          {controls.error}
        </Text>
      )}
    </Stack>
  )
}
