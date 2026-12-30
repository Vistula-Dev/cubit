import type { ConversationModelTarget } from '../../../../../shared/modelTargets'
import { newChanges } from '../../../../../shared/workItems/changeSet'
import { conversationStore } from '../../workbench/entityStores'
import { useCallback, useState, useSyncExternalStore } from 'react'
import type { ReportError } from '../useConversation'
import { useConversationAction } from '../useConversationAction'
import { StartReviewModal } from './StartReviewModal'
import { useOpenConversation } from '../conversationNavigationContext'
import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, FloppyDiskIcon, GitDiffIcon } from '@phosphor-icons/react'
import { unavailableMessage } from '../../../utils/useTrackedRequest'
import { useVisibleQuery } from '../../../utils/useVisibleQuery'
import { useTabActive } from '../../workbench/tabContext'
import { useWorkbenchCommands } from '../../workbench/useWorkbenchCommands'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationPermission,
  type ConversationSummary
} from '../../../../../shared/conversations'
import { ChangeStatusLine, type ImplementationStatus } from './ChangeStatusLine'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetrySummary } from './RetrySummary'
import { buttonClass } from '../../controlClasses'

interface ImplementationActionsProps {
  conversation: Conversation
  permission: ConversationPermission
  onOpenDiff: (diff: string) => void
  modelBlocked: boolean
  onError: ReportError
}

function useImplementationChanges({ id, turns }: Conversation): {
  /** Null while the first answer is awaited. */
  changes: ImplementationStatus | null
  clear: () => void
} {
  const active = isConversationTurnActive(turns.at(-1))
  const [revision, setRevision] = useState(0)
  const reply = useVisibleQuery(
    JSON.stringify([id, active, revision]),
    () =>
      window.api.conversations
        .request({ action: 'implementationStatus', conversationId: id })
        .catch(() => ({ ok: false as const, error: unavailableMessage })),
    useTabActive(),
    3000
  )
  return {
    changes:
      reply && !reply.ok
        ? { changeSet: null, status: { state: 'unavailable', reason: reply.error } }
        : reply,
    clear: () => setRevision((value) => value + 1)
  }
}

function useImplementationActions(
  conversation: Conversation,
  permission: ConversationPermission,
  onError: ReportError
): {
  active: boolean
  busy: boolean
  saving: boolean
  /** Shown in the dialog that starts the Review. */
  reviewError: string | null
  changes: ImplementationStatus | null
  checkAgain: () => void
  switchBack: () => Promise<void>
  finish: (target?: ConversationModelTarget) => Promise<boolean>
  saveVersion: () => Promise<void>
  resume: (expectedTurnId?: string | null) => Promise<void>
  review: ConversationSummary | undefined
} {
  const openConversation = useOpenConversation()
  const tabActive = useTabActive()
  const subscribe = useCallback(
    (listener: () => void) => (tabActive ? conversationStore.subscribe(listener) : () => {}),
    [tabActive]
  )
  const getReview = useCallback(
    () =>
      conversationStore
        .getSnapshot()
        .find(
          ({ purpose, workItemId }) =>
            purpose === 'review' && workItemId === conversation.workItemId
        ),
    [conversation.workItemId]
  )
  const review = useSyncExternalStore(subscribe, getReview)
  const { changes, clear } = useImplementationChanges(conversation)
  const action = useConversationAction(onError)
  const saveAction = useConversationAction(onError)
  const reviewStart = useConversationAction()
  const conversationId = conversation.id
  return {
    active: isConversationTurnActive(conversation.turns.at(-1)),
    busy: action.busy || saveAction.busy || reviewStart.busy,
    saving: saveAction.busy,
    reviewError: reviewStart.error,
    changes,
    checkAgain: clear,
    switchBack: async () => {
      if (await action.run({ action: 'returnToWorkItemBranch', conversationId })) clear()
    },
    finish: async (target) => {
      const { run } = target ? reviewStart : action
      const reply = await run({ action: 'finishImplementation', conversationId, target })
      if (!reply) return false
      clear()
      if (reply.conversation.purpose === 'review') openConversation(reply.conversation)
      return true
    },
    saveVersion: async () => {
      const reply = await saveAction.run({ action: 'saveVersion', conversationId })
      if (!reply) return
      clear()
      if (reply.notSaved)
        onError(reply.output ? `${reply.notSaved}\n${reply.output}` : reply.notSaved)
    },
    resume: async (expectedTurnId) => {
      if (
        await action.run({
          action: 'retryImplementation',
          conversationId,
          permission,
          ...(expectedTurnId === undefined ? {} : { expectedTurnId })
        })
      )
        clear()
    },
    review
  }
}

function ViewChanges({
  conversationId,
  enabled,
  onOpenDiff
}: Pick<ImplementationActionsProps, 'onOpenDiff'> & {
  conversationId: string
  enabled: boolean
}): React.JSX.Element {
  const diff = useConversationAction()
  return (
    <>
      <Button
        radius="xl"
        className="!bg-background-secondary !text-foreground hover:!bg-foreground/10"
        leftSection={<GitDiffIcon aria-hidden />}
        disabled={!enabled || diff.busy}
        loading={diff.busy}
        onClick={async () => {
          const result = await diff.run({
            action: 'implementationChanges',
            conversationId
          })
          if (result) onOpenDiff(result.diff)
        }}
      >
        View all changes
      </Button>
      {diff.error && (
        <Text role="alert" className="text-danger">
          {diff.error}
        </Text>
      )}
    </>
  )
}

function SaveVersionButton({
  busy,
  saving,
  onSave
}: {
  busy: boolean
  saving: boolean
  onSave: () => Promise<void>
}): React.JSX.Element {
  return (
    <Button
      radius="xl"
      className="!bg-background-secondary !text-foreground hover:!bg-foreground/10"
      leftSection={<FloppyDiskIcon aria-hidden size={16} />}
      disabled={busy}
      loading={saving}
      onClick={() => void onSave()}
    >
      Save version
    </Button>
  )
}

function ImplementationButtons({
  onOpenDiff,
  controls,
  conversation,
  canSaveVersion
}: Pick<ImplementationActionsProps, 'onOpenDiff' | 'conversation'> & {
  controls: ReturnType<typeof useImplementationActions>
  canSaveVersion: boolean
}): React.JSX.Element {
  const { active, busy, saving, changes, finish, saveVersion, review } = controls
  const [modal, setModal] = useState(false)
  const ready = !active && !busy && changes?.status.state === 'ready'
  const accept = (): void => {
    if (review) void finish()
    else setModal(true)
  }
  useWorkbenchCommands([{ id: 'run.accept', enabled: ready, run: accept }])
  return (
    <ConversationActionGroup label="Implementation actions">
      <ViewChanges
        conversationId={conversation.id}
        enabled={!!changes?.changeSet?.files.length}
        onOpenDiff={onOpenDiff}
      />
      {canSaveVersion && <SaveVersionButton busy={busy} saving={saving} onSave={saveVersion} />}
      <Button
        radius="xl"
        className={buttonClass}
        rightSection={<ArrowRightIcon aria-hidden size={16} />}
        loading={busy && !saving}
        disabled={!ready}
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
  const controls = useImplementationActions(props.conversation, props.permission, props.onError)
  const interruptedOrFailed = ['failed', 'interrupted'].includes(
    props.conversation.turns.at(-1)?.status ?? ''
  )
  const { changes } = controls
  const canSaveVersion =
    !controls.active &&
    interruptedOrFailed &&
    !!changes?.changeSet &&
    newChanges(changes.changeSet).some(({ uncommitted }) => uncommitted)
  return (
    <Stack align="center" gap="xs" className="py-2">
      <ChangeStatusLine
        changes={changes}
        active={controls.active}
        busy={controls.busy}
        onCheckAgain={controls.checkAgain}
        onSwitchBack={() => void controls.switchBack()}
      />
      <ImplementationButtons {...props} controls={controls} canSaveVersion={canSaveVersion} />
      {!controls.active && interruptedOrFailed && (
        <RetrySummary
          // What blocks the check can also block resuming, so its recovery loads the summary again.
          key={String(changes?.status.state === 'unavailable')}
          conversation={props.conversation}
          mode="resume"
          actionLabel="Resume"
          disabled={controls.busy}
          modelBlocked={props.modelBlocked}
          registerRetryCommand
          onRun={controls.resume}
        />
      )}
    </Stack>
  )
}
