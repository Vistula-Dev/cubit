import type { ConversationModelTarget } from '../../../../../shared/modelTargets'
import { replyError } from '../../../../../shared/actionReply'
import { useWorkbenchRecords } from '../../workbench/workbenchRecordsContext'
import type { ReportError } from '../useConversation'
import { useConversationAction } from '../useConversationAction'
import { StartReviewModal } from './StartReviewModal'
import { useOpenConversation } from '../conversationNavigationContext'
import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitDiffIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useWorkbenchCommands } from '../../workbench/useWorkbenchCommands'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationSummary
} from '../../../../../shared/conversations'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetryConversationButton } from './ImplementationPlans'
import { buttonClass } from '../../controlClasses'

interface ImplementationActionsProps {
  conversation: Conversation
  onOpenDiff: (diff: string) => void
  modelBlocked: boolean
  onError: ReportError
}

interface ImplementationChanges {
  diff: string
  hasChanges: boolean
}

function useImplementationChanges({ id, turns }: Conversation): {
  changes: ImplementationChanges | null
  error: string | null
  clear: () => void
} {
  const active = isConversationTurnActive(turns.at(-1))
  const [changes, setChanges] = useState<ImplementationChanges | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let disposed = false
    const refresh = async (): Promise<void> => {
      const reply = await window.api.conversations
        .request({ action: 'implementationChanges', conversationId: id })
        .catch(() => ({ ok: false as const, error: 'Changes unavailable.' }))
      if (disposed) return
      setChanges(reply.ok ? { diff: reply.diff, hasChanges: reply.hasChanges } : null)
      setError(replyError(reply))
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 3000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [id, active])
  return { changes, error, clear: () => setChanges(null) }
}

function useImplementationActions(
  conversation: Conversation,
  onError: ReportError
): {
  active: boolean
  busy: boolean
  changesError: string | null
  /** Shown in the dialog that starts the Review. */
  reviewError: string | null
  changes: ImplementationChanges | null
  finish: (target?: ConversationModelTarget) => Promise<boolean>
  resume: () => Promise<void>
  review: ConversationSummary | undefined
} {
  const openConversation = useOpenConversation()
  const { conversations } = useWorkbenchRecords()
  const { changes, error: changesError, clear } = useImplementationChanges(conversation)
  const action = useConversationAction(onError)
  const reviewStart = useConversationAction()
  const conversationId = conversation.id
  return {
    active: isConversationTurnActive(conversation.turns.at(-1)),
    busy: action.busy || reviewStart.busy,
    changesError,
    reviewError: reviewStart.error,
    changes,
    finish: async (target) => {
      const { run } = target ? reviewStart : action
      const reply = await run({ action: 'finishImplementation', conversationId, target })
      if (!reply) return false
      clear()
      if (reply.conversation.purpose === 'review') openConversation(reply.conversation)
      return true
    },
    resume: async () => {
      if (await action.run({ action: 'retryImplementation', conversationId })) clear()
    },
    review: conversations.find(
      ({ purpose, workItemId }) => purpose === 'review' && workItemId === conversation.workItemId
    )
  }
}

function ImplementationButtons({
  onOpenDiff,
  controls,
  conversation
}: Pick<ImplementationActionsProps, 'onOpenDiff' | 'conversation'> & {
  controls: ReturnType<typeof useImplementationActions>
}): React.JSX.Element {
  const { active, busy, changes, finish, review } = controls
  const [modal, setModal] = useState(false)
  const accept = (): void => {
    if (review) void finish()
    else setModal(true)
  }
  useWorkbenchCommands([
    { id: 'run.accept', enabled: !active && !busy && !!changes?.hasChanges, run: accept }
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
        disabled={active || busy || !changes?.hasChanges}
        onClick={accept}
      >
        Accept implementation
      </Button>
      {modal && (
        <StartReviewModal
          initialTarget={conversation.target}
          busy={busy}
          error={controls.reviewError}
          onClose={() => setModal(false)}
          onConfirm={async (target) => {
            if (await finish(target)) setModal(false)
          }}
        />
      )}
    </ConversationActionGroup>
  )
}

export function ImplementationActions(props: ImplementationActionsProps): React.JSX.Element {
  const controls = useImplementationActions(props.conversation, props.onError)
  return (
    <Stack align="center" gap="xs" className="py-2">
      <ImplementationButtons {...props} controls={controls} />
      {!controls.active &&
        !props.modelBlocked &&
        controls.changes &&
        ['failed', 'interrupted'].includes(props.conversation.turns.at(-1)?.status ?? '') && (
          <RetryConversationButton label="Retry" disabled={controls.busy} retry={controls.resume} />
        )}
      {controls.changesError && (
        <Text role="alert" className="text-danger">
          {controls.changesError}
        </Text>
      )}
    </Stack>
  )
}
