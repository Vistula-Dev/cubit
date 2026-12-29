import { Button, Group, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import type { Conversation, ConversationPermission } from '../../../../../shared/conversations'
import { getPlanningProposal } from '../../../../../shared/workItems/planning'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import type { WorkItem } from '../../../models/WorkItem'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import { DiffPreview } from '../DiffPreview'
import { ImplementationActions } from './ImplementationActions'
import { PlanActionGroup, RetryConversationButton } from './ImplementationPlans'
import { ReviewActions } from './ReviewActions'
import type { ReportError, SendMessage } from '../useConversation'

function MethodRestartButton({
  disabled,
  onRestart
}: {
  disabled: boolean
  onRestart: () => void
}): React.JSX.Element {
  return (
    <Group justify="center" className="py-2">
      <Button
        disabled={disabled}
        variant="subtle"
        size="xs"
        radius="xl"
        className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary"
        leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
        onClick={onRestart}
      >
        Restart with current skills
      </Button>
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
  send,
  onError
}: StageActionsProps & {
  workItem: WorkItem
  planningBlocked: boolean
  send: SendMessage
}): React.JSX.Element {
  const proposal = getPlanningProposal(conversation, workItem)
  const interrupted = ['failed', 'interrupted'].includes(conversation.turns.at(-1)?.status ?? '')
  return (
    <>
      {proposal && (
        <PlanActionGroup conversation={conversation} proposalId={proposal.id} onError={onError} />
      )}
      {interrupted && !planningBlocked && (
        <RetryConversationButton
          disabled={busy || modelBlocked}
          retry={() =>
            send(
              'Please retry the interrupted planning turn. Use our conversation and repository findings so far, resolve any outstanding questions with me, and finish generating the implementation plan using the required framework. Do not implement it.',
              { permission: 'restricted', attachments: [] }
            )
          }
        />
      )}
    </>
  )
}

/** What the user can do next at the workflow stage of a Conversation. */
export function ConversationStageActions({
  permission,
  planningBlocked,
  send,
  onRestartMethod,
  ...props
}: StageActionsProps & {
  permission: ConversationPermission
  planningBlocked: boolean
  send: SendMessage
  onRestartMethod: () => void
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
          send={send}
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
          onError={onError}
        />
      )}
      {conversation.methodRestartAvailable && (
        <MethodRestartButton
          disabled={
            busy ||
            !workItem ||
            getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !== stage
          }
          onRestart={onRestartMethod}
        />
      )}
      {conversation.sourceIdeaId && (
        <Text size="sm">
          Generation method history is read-only. Continue the original Idea Conversation.
        </Text>
      )}
    </>
  )
}
