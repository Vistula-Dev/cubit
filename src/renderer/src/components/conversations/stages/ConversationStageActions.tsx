import { Group, Text } from '@mantine/core'
import type { Conversation, ConversationPermission } from '../../../../../shared/conversations'
import { getPlanningProposal } from '../../../../../shared/workItems/planning'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import type { WorkItem } from '../../../models/WorkItem'
import { ideaStore } from '../../workbench/entityStores'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import { useTabActive } from '../../workbench/tabContext'
import { useEntity } from '../../workbench/useEntityStore'
import { DiffPreview } from '../DiffPreview'
import { ImplementationActions } from './ImplementationActions'
import { PlanActionGroup } from './ImplementationPlans'
import { RetrySummary } from './RetrySummary'
import { ReviewActions } from './ReviewActions'
import type { ReportError } from '../useConversation'

function SourceIdeaNotice({
  ideaId,
  onOpenIdea
}: {
  ideaId: string
  onOpenIdea?: (ideaId: string) => void
}): React.JSX.Element {
  const idea = useEntity(ideaStore, ideaId, useTabActive())
  return (
    <Group justify="center" gap="xs" className="py-2">
      <Text size="sm" className="!text-foreground-secondary">
        Generation method history is read-only.{' '}
        {idea && onOpenIdea ? (
          <>
            Continue in{' '}
            <a
              href="#"
              className="text-foreground underline"
              onClick={(event) => {
                event.preventDefault()
                onOpenIdea(ideaId)
              }}
            >
              {idea.title}
            </a>
            .
          </>
        ) : (
          'Continue the original Idea Conversation.'
        )}
      </Text>
    </Group>
  )
}

interface StageActionsProps {
  conversation: Conversation
  workItem: WorkItem | null
  /** A Turn, difficulty estimate or Review start is in progress. */
  busy: boolean
  modelBlocked: boolean
  onError: ReportError
}

function PlanningActions({
  conversation,
  workItem,
  busy,
  modelBlocked,
  planningBlocked,
  onRetryPlanning,
  onError
}: StageActionsProps & {
  workItem: WorkItem
  planningBlocked: boolean
  onRetryPlanning: (expectedTurnId?: string | null) => Promise<void>
}): React.JSX.Element {
  const proposal = getPlanningProposal(conversation, workItem)
  const interrupted = ['failed', 'interrupted'].includes(conversation.turns.at(-1)?.status ?? '')
  return (
    <>
      {proposal && (
        <PlanActionGroup conversation={conversation} proposalId={proposal.id} onError={onError} />
      )}
      {interrupted && !planningBlocked && (
        <RetrySummary
          conversation={conversation}
          mode="resume"
          actionLabel="Retry planning"
          disabled={busy}
          modelBlocked={modelBlocked}
          registerRetryCommand
          onRun={onRetryPlanning}
        />
      )}
    </>
  )
}

/** What the user can do next at the workflow stage of a Conversation. */
export function ConversationStageActions({
  permission,
  planningBlocked,
  onRetryPlanning,
  onRestartMethod,
  onOpenIdea,
  ...props
}: StageActionsProps & {
  permission: ConversationPermission
  planningBlocked: boolean
  onRetryPlanning: (expectedTurnId?: string | null) => Promise<void>
  onRestartMethod: (expectedTurnId?: string | null) => Promise<void>
  onOpenIdea?: (ideaId: string) => void
}): React.JSX.Element {
  const { conversation, workItem, busy, modelBlocked, onError } = props
  const { show } = useSupportingPanel()
  const { purpose } = conversation
  const governed = purpose === 'implementation' || purpose === 'review'
  const stage = governed ? 'implementing' : 'planning'
  return (
    <>
      {workItem && !governed && (
        <PlanningActions
          {...props}
          workItem={workItem}
          planningBlocked={planningBlocked}
          onRetryPlanning={onRetryPlanning}
        />
      )}
      {purpose === 'implementation' && (
        <ImplementationActions
          modelBlocked={modelBlocked}
          conversation={conversation}
          permission={permission}
          onError={onError}
          onOpenDiff={(diff) =>
            show({
              title: 'Worktree changes',
              content: <DiffPreview key={crypto.randomUUID()} diff={diff} />
            })
          }
        />
      )}
      {purpose === 'review' && workItem && (
        <ReviewActions
          conversation={conversation}
          workItem={workItem}
          active={busy}
          modelBlocked={modelBlocked}
          onError={onError}
        />
      )}
      {conversation.methodRestartAvailable && (
        <RetrySummary
          conversation={conversation}
          mode="restartMethod"
          actionLabel="Restart with current skills"
          disabled={
            busy ||
            !workItem ||
            getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !== stage
          }
          modelBlocked={modelBlocked}
          onRun={onRestartMethod}
        />
      )}
      {conversation.sourceIdeaId && (
        <SourceIdeaNotice ideaId={conversation.sourceIdeaId} onOpenIdea={onOpenIdea} />
      )}
    </>
  )
}
