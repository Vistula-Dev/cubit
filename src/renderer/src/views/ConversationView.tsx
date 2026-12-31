import { ConversationTime } from '../components/conversations/TurnTime'
import { Stack, Text } from '@mantine/core'
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo } from 'react'
import {
  retryableTurn,
  isConversationTurnActive,
  type Conversation,
  type ConversationAttachment,
  type ConversationEarlierAttempt,
  type ConversationTurn
} from '../../../shared/conversations'
import { availableModelTargets } from '../../../shared/modelTargets'
import { canContinuePlanning, isPlanningEstimatePending } from '../../../shared/workItems/planning'
import type { Project } from '../../../shared/projects'
import { providerIds } from '../../../shared/providers'
import { AttachmentPreview } from '../components/conversations/AttachmentPreview'
import { ConversationComposer } from '../components/conversations/composer/ConversationComposer'
import { TryAgainAction } from '../components/conversations/TryAgainAction'
import {
  useMessageBranch,
  type MessageBranch
} from '../components/conversations/composer/useMessageBranch'
import {
  useConversationPermission,
  type ConversationAccess
} from '../components/conversations/composer/useConversationPermission'
import {
  ConversationHeader,
  type ConversationStage
} from '../components/conversations/ConversationHeader'
import { ConversationScrollArea } from '../components/conversations/ConversationScrollArea'
import { SavedAttachmentPreview } from '../components/conversations/ConversationSidePanels'
import { EarlierAttempt } from '../components/conversations/EarlierAttempt'
import { GoBackSection } from '../components/conversations/GoBackDialog'
import { ConversationStageActions } from '../components/conversations/stages/ConversationStageActions'
import { PlanningEstimate } from '../components/conversations/stages/PlanningEstimate'
import { ReviewChecks } from '../components/conversations/stages/ReviewChecks'
import { TurnView } from '../components/conversations/TurnView'
import {
  useConversation,
  type ConversationController,
  type ConversationSelection
} from '../components/conversations/useConversation'
import { useGoBack, type GoBackControls } from '../components/conversations/useGoBack'
import { useLiveConversation } from '../components/conversations/useLiveConversation'
import { useProviderStatuses } from '../components/modelTargets/useProviderStatuses'
import { useSupportingPanel } from '../components/workbench/supportingPanelContext'
import type { WorkItem } from '../models/WorkItem'

const DiffPreview = lazy(() =>
  import('../components/conversations/DiffPreview').then(({ DiffPreview }) => ({
    default: DiffPreview
  }))
)

interface ConversationViewProps {
  conversationId: string | null
  onConversationChange: (selection: ConversationSelection) => void
  onOpenWorkItem: (workItemId: string) => void
  onOpenIdea?: (ideaId: string) => void
  disabled?: boolean
  onSaveFinding?: (turn: ConversationTurn) => void
  resultActions?: React.ReactNode
  advisory?: boolean
  project?: Project
  focusComposer?: boolean
  onComposerFocused?: () => void
}

function groupEarlierAttempts(
  turns: readonly ConversationTurn[],
  earlierAttempts: readonly ConversationEarlierAttempt[]
): {
  byAnchor: Map<string | null, ConversationEarlierAttempt[]>
  unanchored: ConversationEarlierAttempt[]
} {
  const knownTurns = new Set<string>(turns.map(({ id }) => id))
  for (const attempt of earlierAttempts) for (const turn of attempt.turns) knownTurns.add(turn.id)
  const byAnchor = new Map<string | null, ConversationEarlierAttempt[]>()
  const unanchored: ConversationEarlierAttempt[] = []
  for (const attempt of earlierAttempts) {
    if (attempt.afterTurnId !== null && !knownTurns.has(attempt.afterTurnId)) {
      unanchored.push(attempt)
      continue
    }
    const list = byAnchor.get(attempt.afterTurnId) ?? []
    list.push(attempt)
    byAnchor.set(attempt.afterTurnId, list)
  }
  return { byAnchor, unanchored }
}

function EarlierAttemptList({
  attempts,
  byAnchor,
  conversationId,
  purpose,
  hasWorkItem,
  goBack,
  onOpenDiff,
  onOpenAttachment
}: {
  attempts: readonly ConversationEarlierAttempt[]
  byAnchor: ReadonlyMap<string | null, readonly ConversationEarlierAttempt[]>
  conversationId: string
  purpose?: Conversation['purpose']
  hasWorkItem: boolean
  goBack: GoBackControls
  onOpenDiff: (diff: string, file?: string) => void
  onOpenAttachment?: (turnId: string, index: number, name: string) => void
}): React.JSX.Element | null {
  if (!attempts.length) return null
  return (
    <>
      {attempts.map((attempt) => (
        <EarlierAttempt
          key={attempt.id}
          attempt={attempt}
          nestedByAnchor={byAnchor}
          conversationId={conversationId}
          purpose={purpose}
          hasWorkItem={hasWorkItem}
          goBack={goBack}
          onOpenDiff={onOpenDiff}
          onOpenAttachment={onOpenAttachment}
        />
      ))}
    </>
  )
}

function useConversationPanelOpeners(conversationId: string | undefined): {
  openAttachment: (turnId: string, index: number, name: string) => void
  openDiff: (diff: string, file?: string) => void
} {
  const { show } = useSupportingPanel()
  const openAttachment = useCallback(
    (turnId: string, index: number, name: string): void => {
      if (!conversationId) return
      show({
        id: `attachment:${conversationId}:${turnId}:${index}`,
        title: name,
        content: (
          <SavedAttachmentPreview conversationId={conversationId} turnId={turnId} index={index} />
        )
      })
    },
    [conversationId, show]
  )
  const openDiff = useCallback(
    (diff: string, file?: string): void =>
      show({
        title: 'Git diff',
        content: (
          <Suspense fallback={<Text>Loading diff...</Text>}>
            <DiffPreview key={crypto.randomUUID()} diff={diff} file={file} />
          </Suspense>
        )
      }),
    [show]
  )
  return { openAttachment, openDiff }
}

function ConversationTurns({
  conversation,
  turns,
  sentAt,
  workItem,
  onSaveFinding,
  onPermission,
  retryAction,
  onError
}: Pick<ConversationViewProps, 'onSaveFinding'> &
  Pick<ConversationController, 'conversation' | 'turns' | 'sentAt'> & {
    workItem: WorkItem | null
    retryAction?: React.ReactNode
    onPermission: ConversationController['respondToPermission']
    onError: ConversationController['reportError']
  }): React.JSX.Element {
  const conversationId = conversation?.id
  const { openAttachment, openDiff } = useConversationPanelOpeners(conversationId)
  const { byAnchor, unanchored } = useMemo(
    () => groupEarlierAttempts(turns, conversation?.earlierAttempts ?? []),
    [turns, conversation?.earlierAttempts]
  )
  const goBack = useGoBack(conversation, workItem, onError)
  const purpose = workItem ? conversation?.purpose : undefined
  const hasWorkItem = Boolean(workItem && conversation)
  const sharedAttemptProps = {
    byAnchor,
    conversationId: conversationId ?? '',
    purpose,
    hasWorkItem,
    goBack: goBack.controls,
    onOpenDiff: openDiff,
    onOpenAttachment: conversationId ? openAttachment : undefined
  }
  return (
    <Stack aria-live="polite">
      <EarlierAttemptList attempts={byAnchor.get(null) ?? []} {...sharedAttemptProps} />
      {turns.map((turn, index) => (
        <Fragment key={turn.id}>
          <div
            data-turn-id={turn.id}
            className={isConversationTurnActive(turn) ? undefined : 'completed-turn'}
          >
            <TurnView
              purpose={purpose}
              hasWorkItem={hasWorkItem}
              conversationId={conversationId ?? ''}
              streamRevision={
                isConversationTurnActive(turn) ? (conversation?.streamRevision ?? 0) : 0
              }
              onPermission={onPermission}
              onOpenDiff={openDiff}
              onOpenAttachment={conversation?.turns.includes(turn) ? openAttachment : undefined}
              sentAt={index === turns.length - 1 ? sentAt : undefined}
              turn={turn}
              onSaveFinding={onSaveFinding}
              versions={goBack.controls.versionsByTurn.get(turn.id)}
              // Only Turns with versions are drawn again when going back changes.
              goBack={goBack.controls.versionsByTurn.has(turn.id) ? goBack.controls : undefined}
            />
            {index === turns.length - 1 && retryAction}
          </div>
          <EarlierAttemptList attempts={byAnchor.get(turn.id) ?? []} {...sharedAttemptProps} />
        </Fragment>
      ))}
      <EarlierAttemptList attempts={unanchored} {...sharedAttemptProps} />
      {conversation && (
        <GoBackSection conversation={conversation} goBack={goBack} onError={onError} />
      )}
    </Stack>
  )
}

const stages: Partial<Record<Conversation['purpose'], ConversationStage>> = {
  implementation: 'implementing',
  review: 'review'
}

/**
 * Provider statuses, checked again when a Conversation opens so its models are current. A Turn that
 * starts clears why that check failed.
 */
function useCheckedProviders(active: boolean): ReturnType<typeof useProviderStatuses> {
  const providers = useProviderStatuses()
  const { send, clearError } = providers
  useEffect(() => {
    for (const id of providerIds) void send({ action: 'refresh', id })
  }, [send])
  useEffect(() => {
    if (active) clearError()
  }, [active, clearError])
  return providers
}

function ConversationComposerSection({
  advisory,
  stage,
  busy,
  access,
  git,
  modelBlocked,
  planningBlocked,
  disabled,
  project,
  conversationId,
  controller,
  workItem,
  targets,
  providerError,
  resultActions,
  onOpenIdea,
  focusComposer,
  onComposerFocused,
  onPreviewAttachment
}: Pick<
  ConversationViewProps,
  | 'project'
  | 'resultActions'
  | 'conversationId'
  | 'onOpenIdea'
  | 'focusComposer'
  | 'onComposerFocused'
> & {
  advisory: boolean
  stage: ConversationStage
  access: ConversationAccess
  git: MessageBranch
  busy: boolean
  modelBlocked: boolean
  planningBlocked: boolean
  disabled: boolean
  controller: ConversationController
  workItem: WorkItem | null
  targets: ReturnType<typeof availableModelTargets>
  providerError: string | null
  onPreviewAttachment: (attachment: ConversationAttachment) => void
}): React.JSX.Element {
  const { active, conversation, target, send } = controller
  return (
    <section
      aria-label="Message composer"
      className={`mt-4 flex min-h-0 flex-col [&_[role=textbox]]:max-h-40 [&_[role=textbox]]:overflow-y-auto ${workItem ? (stage === 'planning' ? 'overflow-y-auto' : 'max-h-[calc(100%-8rem)] shrink-0 overflow-y-auto') : ''}`}
    >
      {conversation && (
        <div className="text-center [&:not(:empty)]:mb-3">
          <ConversationTime conversation={conversation} />
        </div>
      )}
      {conversation && (
        <ConversationStageActions
          conversation={conversation}
          permission={access.permission}
          workItem={workItem}
          busy={busy}
          modelBlocked={modelBlocked}
          planningBlocked={planningBlocked}
          onError={controller.reportError}
          onRetryPlanning={controller.retryPlanning}
          onRestartMethod={controller.restartMethod}
          onOpenIdea={onOpenIdea}
        />
      )}
      {!active && resultActions}
      <ConversationComposer
        stage={stage}
        active={busy}
        advisory={advisory}
        autoFocus={focusComposer}
        onAutoFocused={onComposerFocused}
        blocked={modelBlocked || planningBlocked}
        git={git}
        access={access}
        disabled={disabled || !!conversation?.sourceIdeaId || (!project && !advisory)}
        conversationId={conversation?.id ?? conversationId ?? undefined}
        projectId={project?.id}
        workItemId={conversation?.workItemId ?? null}
        target={target}
        targetIsDefault={controller.targetIsDefault}
        targets={targets}
        onTarget={controller.selectTarget}
        error={controller.error ?? providerError}
        onError={controller.reportError}
        onSend={send}
        onStop={controller.stop}
        queuedMessages={conversation?.queuedMessages ?? []}
        onRemoveQueued={controller.removeQueuedMessage}
        onResumeQueue={controller.resumeQueue}
        onPreviewAttachment={onPreviewAttachment}
      />
    </section>
  )
}

export default function ConversationView({
  conversationId,
  onConversationChange,
  onOpenWorkItem,
  onOpenIdea,
  project,
  advisory = false,
  onSaveFinding,
  resultActions,
  disabled = false,
  focusComposer = false,
  onComposerFocused
}: ConversationViewProps): React.JSX.Element {
  const controller = useConversation(project?.id, conversationId, onConversationChange)
  const { active, conversation, turns, target } = controller
  const starting = turns.at(-1)?.status === 'starting'
  const { show } = useSupportingPanel()
  const { statuses, error: providerError } = useCheckedProviders(active)
  const { workItem } = useLiveConversation(conversation)
  const targets = useMemo(() => availableModelTargets(statuses), [statuses])
  const stage = (conversation && stages[conversation.purpose]) ?? 'planning'
  const governed = stage !== 'planning'
  const run = conversation?.reviewRun ?? conversation?.implementationRun
  const planningBlocked = Boolean(workItem && !governed && !run && !canContinuePlanning(workItem))
  const provider = statuses.find(({ id }) => id === target?.providerId)
  const modelBlocked =
    Boolean(conversation || target) &&
    !(provider?.available && provider.models.some(({ id }) => id === target?.modelId))
  const busy =
    active ||
    Boolean(workItem && isPlanningEstimatePending(workItem)) ||
    (stage === 'review' && run?.status === 'starting')

  const access = useConversationPermission({
    advisory,
    stage,
    conversation,
    conversationId,
    turns,
    onSelect: controller.selectPermission
  })
  const git = useMessageBranch({
    projectId: project?.id,
    workItemId: conversation?.workItemId ?? null,
    active: busy,
    writable: !access.readOnly && access.permission !== 'restricted'
  })
  const failed = conversation && retryableTurn(conversation)
  return (
    <main className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col">
      <ConversationScrollArea
        key={conversation?.id ?? conversationId ?? 'new'}
        followKey={conversation?.updatedAt}
      >
        {!advisory && (
          <ConversationHeader
            conversation={conversation}
            onOpenWorkItem={onOpenWorkItem}
            stage={stage}
            workItem={workItem}
          />
        )}
        {workItem && !governed && <PlanningEstimate workItem={workItem} />}
        {workItem && stage === 'review' && <ReviewChecks timeline={workItem.timeline} />}
        <ConversationTurns
          conversation={conversation}
          turns={turns}
          sentAt={controller.sentAt}
          workItem={workItem}
          onSaveFinding={onSaveFinding}
          retryAction={
            conversation &&
            failed &&
            failed === turns.at(-1) &&
            !disabled && (
              <TryAgainAction
                key={failed.id}
                turn={failed}
                conversationId={conversation.id}
                disabled={
                  busy || modelBlocked || !!conversation.retryingTurnId || (!project && !advisory)
                }
                git={advisory ? null : git}
                permission={access.permission}
                retry={controller.retryTurn}
              />
            )
          }
          onPermission={controller.respondToPermission}
          onError={controller.reportError}
        />
        <Text aria-atomic="true" aria-live="polite" className="sr-only" role="status">
          {starting
            ? 'The agent is starting.'
            : active
              ? 'The agent is streaming a response.'
              : 'The agent is not streaming.'}
        </Text>
      </ConversationScrollArea>
      <ConversationComposerSection
        git={git}
        access={access}
        advisory={advisory}
        stage={stage}
        busy={busy}
        modelBlocked={modelBlocked}
        planningBlocked={planningBlocked}
        disabled={disabled}
        project={project}
        conversationId={conversationId}
        controller={controller}
        workItem={workItem}
        targets={targets}
        providerError={providerError}
        resultActions={resultActions}
        onOpenIdea={onOpenIdea}
        focusComposer={focusComposer}
        onComposerFocused={onComposerFocused}
        onPreviewAttachment={(attachment) =>
          show({
            title: attachment.name,
            content: <AttachmentPreview key={crypto.randomUUID()} attachment={attachment} />
          })
        }
      />
    </main>
  )
}
