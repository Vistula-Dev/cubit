import { Stack, Text } from '@mantine/core'
import { lazy, Suspense, useCallback, useEffect, useMemo } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationAttachment,
  type ConversationTurn
} from '../../../shared/conversations'
import { availableModelTargets } from '../../../shared/modelTargets'
import { canContinuePlanning, isPlanningEstimatePending } from '../../../shared/workItems/planning'
import type { Project } from '../../../shared/projects'
import { providerIds } from '../../../shared/providers'
import { AttachmentPreview } from '../components/conversations/AttachmentPreview'
import { ConversationComposer } from '../components/conversations/composer/ConversationComposer'
import { useConversationPermission } from '../components/conversations/composer/useConversationPermission'
import {
  ConversationHeader,
  type ConversationStage
} from '../components/conversations/ConversationHeader'
import { ConversationScrollArea } from '../components/conversations/ConversationScrollArea'
import { SavedAttachmentPreview } from '../components/conversations/ConversationSidePanels'
import { ConversationStageActions } from '../components/conversations/stages/ConversationStageActions'
import { PlanningEstimate } from '../components/conversations/stages/PlanningEstimate'
import { ReviewChecks } from '../components/conversations/stages/ReviewChecks'
import { TurnView } from '../components/conversations/TurnView'
import {
  useConversation,
  type ConversationController,
  type ConversationSelection
} from '../components/conversations/useConversation'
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
  disabled?: boolean
  onSaveFinding?: (turn: ConversationTurn) => void
  resultActions?: React.ReactNode
  advisory?: boolean
  project?: Project
}

function ConversationTurns({
  conversation,
  turns,
  sentAt,
  workItem,
  onSaveFinding,
  onPermission
}: Pick<ConversationViewProps, 'onSaveFinding'> &
  Pick<ConversationController, 'conversation' | 'turns' | 'sentAt'> & {
    workItem: WorkItem | null
    onPermission: ConversationController['respondToPermission']
  }): React.JSX.Element {
  const { show } = useSupportingPanel()
  const conversationId = conversation?.id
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
  return (
    <Stack aria-live="polite">
      {turns.map((turn, index) => (
        <div
          key={turn.id}
          data-turn-id={turn.id}
          className={isConversationTurnActive(turn) ? undefined : 'completed-turn'}
        >
          <TurnView
            purpose={workItem ? conversation?.purpose : undefined}
            hasWorkItem={Boolean(workItem && conversation)}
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
          />
        </div>
      ))}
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
  onPreviewAttachment
}: Pick<ConversationViewProps, 'project' | 'resultActions' | 'conversationId'> & {
  advisory: boolean
  stage: ConversationStage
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
  const { active, conversation, turns, target, send } = controller
  const access = useConversationPermission({
    advisory,
    stage,
    conversation,
    conversationId,
    turns,
    onSelect: controller.selectPermission
  })
  return (
    <section
      aria-label="Message composer"
      className={`mt-4 flex min-h-0 flex-col [&_[role=textbox]]:max-h-40 [&_[role=textbox]]:overflow-y-auto ${workItem ? 'max-h-[50%] shrink-0 overflow-y-auto' : ''}`}
    >
      {conversation && (
        <ConversationStageActions
          conversation={conversation}
          permission={access.permission}
          workItem={workItem}
          busy={busy}
          modelBlocked={modelBlocked}
          planningBlocked={planningBlocked}
          send={send}
          onError={controller.reportError}
          onRestartMethod={() => void controller.restartMethod()}
        />
      )}
      {!active && resultActions}
      <ConversationComposer
        stage={stage}
        active={busy}
        advisory={advisory}
        blocked={modelBlocked || planningBlocked}
        access={access}
        disabled={disabled || !!conversation?.sourceIdeaId || (!project && !advisory)}
        conversationId={conversation?.id ?? conversationId ?? undefined}
        projectId={project?.id}
        workItemId={conversation?.workItemId ?? null}
        target={target}
        targets={targets}
        onTarget={controller.selectTarget}
        error={controller.error ?? providerError}
        onError={controller.reportError}
        onSend={send}
        onStop={controller.stop}
        onPreviewAttachment={onPreviewAttachment}
      />
    </section>
  )
}

export default function ConversationView({
  conversationId,
  onConversationChange,
  onOpenWorkItem,
  project,
  advisory = false,
  onSaveFinding,
  resultActions,
  disabled = false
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
          onPermission={controller.respondToPermission}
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
