import { StartReviewModal } from './StartReviewModal'
import { useOpenConversation } from './conversationNavigationContext'
import type { ConversationModelTarget } from '../../../../shared/conversations'
import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitDiffIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useWorkbenchCommands } from '../workspace/useWorkbenchCommands'
import { isConversationTurnActive, type Conversation } from '../../../../shared/conversations'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetryConversationButton } from './ImplementationPlans'
import { buttonClass } from '../controlClasses'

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
  action: (
    action: 'finishImplementation' | 'resumeImplementation',
    target?: ConversationModelTarget
  ) => Promise<boolean>
  review: Conversation | null
  loaded: boolean
} {
  const openConversation = useOpenConversation()
  const [review, setReview] = useState<Conversation | null>(null)
  const [loaded, setLoaded] = useState(false)
  const active = isConversationTurnActive(conversation.turns.at(-1))
  const [changes, setChanges] = useState<{ diff: string; hasChanges: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [changesError, setChangesError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  useEffect(() => {
    const projectId = conversation.projectId
    if (!projectId) return
    let disposed = false
    const refresh = async (): Promise<void> => {
      const list = await window.api.conversations.request({
        action: 'list',
        projectId
      })
      if (!disposed && list.ok) {
        setReview(
          list.conversations.find(
            (candidate) =>
              candidate.purpose === 'review' && candidate.workItemId === conversation.workItemId
          ) ?? null
        )
        setLoaded(true)
      }
      const reply = await window.api.conversations.request({
        action: 'implementationChanges',
        conversationId: conversation.id
      })
      if (disposed) return
      if (reply.ok) {
        setChanges({ diff: reply.diff, hasChanges: reply.hasChanges })
        setChangesError(null)
      } else {
        setChanges(null)
        setChangesError(reply.error)
      }
    }
    void refresh().catch((cause: unknown) => {
      if (!disposed) {
        setChanges(null)
        setChangesError(cause instanceof Error ? cause.message : 'Changes unavailable.')
      }
    })
    const timer = setInterval(() => void refresh().catch(() => undefined), 3000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [conversation.id, conversation.projectId, conversation.workItemId, active])
  const action = async (
    action: 'finishImplementation' | 'resumeImplementation',
    target?: ConversationModelTarget
  ): Promise<boolean> => {
    setBusy(true)
    setActionError(null)
    try {
      const reply = await window.api.conversations.request({
        action,
        conversationId: conversation.id,
        ...(action === 'finishImplementation' && target ? { target } : {})
      })
      if (!reply.ok) throw new Error(reply.error)
      setChanges(null)
      if (reply.conversation?.purpose === 'review') openConversation(reply.conversation)
      return true
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Implementation action failed.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { active, busy, error: actionError ?? changesError, changes, action, review, loaded }
}

function ImplementationButtons({
  onOpenDiff,
  controls,
  conversation
}: Pick<ImplementationActionsProps, 'onOpenDiff' | 'conversation'> & {
  controls: ReturnType<typeof useImplementationActions>
}): React.JSX.Element {
  const { active, busy, changes, action, review, loaded } = controls
  const [modal, setModal] = useState(false)
  const accept = (): void => {
    if (review) void action('finishImplementation')
    else setModal(true)
  }
  useWorkbenchCommands([
    { id: 'run.accept', enabled: !active && !busy && loaded && !!changes?.hasChanges, run: accept }
  ])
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
        className={buttonClass}
        rightSection={<ArrowRightIcon aria-hidden size={16} />}
        loading={busy}
        disabled={active || busy || !loaded || !changes?.hasChanges}
        onClick={accept}
      >
        Accept implementation
      </Button>
      {modal && (
        <StartReviewModal
          initialTarget={conversation.target}
          busy={busy}
          error={controls.error}
          onClose={() => setModal(false)}
          onConfirm={async (target) => {
            if (await action('finishImplementation', target)) setModal(false)
          }}
        />
      )}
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
            retry={async () => {
              await controls.action('resumeImplementation')
            }}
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
