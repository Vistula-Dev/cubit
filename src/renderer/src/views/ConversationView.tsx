import { Stack, Text } from '@mantine/core'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationTurn
} from '../../../shared/conversations'
import { availableModelTargets } from '../../../shared/modelTargets'
import { canContinuePlanning, isPlanningEstimatePending } from '../../../shared/workItems/planning'
import type { Project } from '../../../shared/projects'
import { providerIds } from '../../../shared/providers'
import { AttachmentPreview } from '../components/conversations/AttachmentPreview'
import { ConversationComposer } from '../components/conversations/composer/ConversationComposer'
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

interface MessageSource {
  turnId: string
  messageId: string
}

interface ConversationViewProps {
  conversationId: string | null
  onConversationChange: (selection: ConversationSelection) => void
  onOpenWorkItem: (workItemId: string) => void
  disabled?: boolean
  onSaveFinding?: (turn: ConversationTurn) => void
  resultActions?: React.ReactNode
  advisory?: boolean
  source?: MessageSource
  project?: Project
}

function useScrollToSource(
  source: MessageSource | undefined,
  conversation: Conversation | null
): React.RefObject<HTMLDivElement | null> {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!source || !conversation) return
    const message = container.current?.querySelector<HTMLElement>(
      `[data-source-message="${source.messageId}"]`
    )
    if (!message) return
    message.scrollIntoView({ block: 'center' })
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      message.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.025)' }, { transform: 'scale(1)' }],
        { duration: 600, easing: 'ease-out' }
      )
  }, [source, conversation])
  return container
}

function ConversationTurns({
  conversation,
  turns,
  sentAt,
  workItem,
  source,
  onSaveFinding,
  onPermission
}: Pick<ConversationViewProps, 'source' | 'onSaveFinding'> &
  Pick<ConversationController, 'conversation' | 'turns' | 'sentAt'> & {
    workItem: WorkItem | null
    onPermission: ConversationController['respondToPermission']
  }): React.JSX.Element {
  const { show } = useSupportingPanel()
  const container = useScrollToSource(source, conversation)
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
    <Stack aria-live="polite" ref={container}>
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
            sourceMessageId={source?.turnId === turn.id ? source.messageId : undefined}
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

export default function ConversationView({
  conversationId,
  onConversationChange,
  onOpenWorkItem,
  project,
  advisory = false,
  onSaveFinding,
  resultActions,
  disabled = false,
  source
}: ConversationViewProps): React.JSX.Element {
  const controller = useConversation(project?.id, conversationId, onConversationChange)
  const { active, conversation, turns, target, send } = controller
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
          source={source}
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
      <section
        aria-label="Message composer"
        className={`mt-4 flex min-h-0 flex-col [&_[role=textbox]]:max-h-40 [&_[role=textbox]]:overflow-y-auto ${workItem ? 'max-h-[50%] shrink-0 overflow-y-auto' : ''}`}
      >
        {conversation && (
          <ConversationStageActions
            conversation={conversation}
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
          defaultPermission={run ? 'allowAll' : 'restricted'}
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
          onPreviewAttachment={(attachment) =>
            show({
              title: attachment.name,
              content: <AttachmentPreview key={crypto.randomUUID()} attachment={attachment} />
            })
          }
        />
      </section>
    </main>
  )
}
