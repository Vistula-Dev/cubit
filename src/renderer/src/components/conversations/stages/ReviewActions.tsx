import { useMemo, useState, type ComponentProps } from 'react'
import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import { getReviewChecks, reviewChangeRequestReasons } from '../../../../../shared/workItems/review'
import { currentVerdict } from '../../../../../shared/workItems/reviewVerdict'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import { GitHubLookupError } from '../../../integrations/github/GitHubLookupError'
import { GitHubPullRequestPanel } from '../../../integrations/github/GitHubWorkItem'
import { connectedGitHubBinding, useGitHubResource } from '../../../integrations/github/useGitHub'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import { projectStore } from '../../workbench/entityStores'
import { useEntity } from '../../workbench/useEntityStore'
import type { ReportError } from '../useConversation'
import { useConversationAction, type ConversationActionState } from '../useConversationAction'
import { ChangeRequestDialog } from './ChangeRequestDialog'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetrySummary } from './RetrySummary'
import { ReviewOptions } from './ReviewChangesModal'
import { ReviewFinishButton } from './ReviewFinishButton'
import { ReviewVerdictStatus } from './ReviewVerdictStatus'
import { useChangeRequestStatus } from './useChangeRequestDraft'

function useReviewCompletion(
  conversationId: string,
  workItem: WorkItemData,
  { run }: ConversationActionState
): {
  delivery: 'local' | 'github' | undefined
  connected: boolean
  checking: boolean
  remoteError: string | null
  refresh: () => void
  pullRequestConflict: boolean
  finish: () => Promise<void>
} {
  const project = useEntity(projectStore, workItem.projectId)
  const delivery = project?.delivery
  const { reply, refresh: refreshProject } = useGitHubResource(
    { action: 'project', projectId: workItem.projectId },
    0,
    delivery !== 'local'
  )
  const bound = Boolean(connectedGitHubBinding(reply))
  const remoteName = reply?.ok ? (reply.binding?.remote ?? '') : ''
  const { reply: repository, refresh: refreshRepository } = useGitHubResource(
    { action: 'repository', projectId: workItem.projectId, remote: remoteName },
    0,
    delivery === 'github' && bound
  )
  const { reply: workItemReply } = useGitHubResource(
    { action: 'syncWorkItem', projectId: workItem.projectId, workItemId: workItem.id },
    0,
    delivery === 'github' && bound
  )
  const { show } = useSupportingPanel()
  const pullRequest = workItemReply?.pullRequest
  const pullRequestConflict = Boolean(
    pullRequest?.state === 'open' && pullRequest.mergeState === 'dirty'
  )
  const finish = async (): Promise<void> => {
    const completionReply = await run({
      action: delivery === 'github' ? 'finalizeReview' : 'completeReview',
      conversationId
    })
    if (completionReply && delivery === 'github')
      show({
        title: 'Pull request details',
        content: (
          <GitHubPullRequestPanel
            scope={{ projectId: workItem.projectId, workItemId: workItem.id }}
          />
        )
      })
  }
  return {
    delivery,
    connected: bound,
    checking: delivery === 'github' && (!reply || (bound && !repository)),
    pullRequestConflict,
    finish,
    refresh: () => {
      void refreshProject()
      if (bound) void refreshRepository()
    },
    remoteError:
      delivery === 'github'
        ? reply && !reply.ok
          ? reply.error
          : bound && repository && !repository.ok
            ? repository.error
            : null
        : null
  }
}

function DraftStatusIndicator({
  hasDraft,
  drafting
}: {
  hasDraft: boolean
  drafting: boolean
}): React.JSX.Element | null {
  if (!hasDraft && !drafting) return null
  return (
    <Group gap="xs" justify="center">
      {hasDraft && (
        <Badge
          size="sm"
          className="!border !border-foreground-secondary/30 !bg-background-secondary !text-foreground !normal-case"
        >
          Draft request
        </Badge>
      )}
      {drafting && (
        <Text size="xs" role="status" className="!text-foreground-secondary">
          Drafting change request…
        </Text>
      )}
    </Group>
  )
}

interface ReviewActionButtonsProps {
  conversation: Conversation
  active: boolean
  busy: boolean
  drafting: boolean
  canRequestChanges: boolean
  modelBlocked: boolean
  completion: ReturnType<typeof useReviewCompletion>
  workItem: WorkItemData
  onRetry: (expectedTurnId: string | null) => Promise<unknown>
  onRequestChanges: () => void
}

function ReviewActionButtons({
  conversation,
  active,
  busy,
  drafting,
  canRequestChanges,
  modelBlocked,
  completion,
  workItem,
  onRetry,
  onRequestChanges
}: ReviewActionButtonsProps): React.JSX.Element {
  const reviewCompleted = conversation.turns.at(-1)?.status === 'completed'
  return (
    <ConversationActionGroup label="Review actions">
      <ReviewOptions
        conversation={conversation}
        modelBlocked={modelBlocked}
        disabled={active || busy || drafting}
        canRequestChanges={canRequestChanges}
        onRetry={onRetry}
      />
      <ReviewFinishButton
        conversation={conversation}
        active={active || drafting}
        busy={busy}
        primary={!canRequestChanges}
        delivery={completion.delivery}
        connected={completion.connected}
        checking={completion.checking}
        error={completion.remoteError}
        workItem={workItem}
        finish={completion.finish}
      />
      {canRequestChanges && (
        <Button
          radius="xl"
          className="!bg-foreground !px-3 !text-sm !text-background disabled:!opacity-50"
          disabled={active || busy || !reviewCompleted}
          onClick={onRequestChanges}
        >
          Request changes…
        </Button>
      )}
    </ConversationActionGroup>
  )
}

interface ReviewStatusProps {
  conversation: Conversation
  active: boolean
  busy: boolean
  modelBlocked: boolean
  retry: (expectedTurnId: string | null) => Promise<unknown>
}

function ReviewStatus({
  conversation,
  active,
  busy,
  modelBlocked,
  retry
}: ReviewStatusProps): React.JSX.Element | null {
  if (active) return <Text size="xs">Review is running. Wait for it to finish.</Text>
  const turn = conversation.turns.at(-1)
  if (turn?.status === 'completed' && turn.runId === conversation.reviewRun?.id) return null
  const reason =
    turn?.status === 'interrupted'
      ? 'The last response was stopped.'
      : turn?.status === 'failed'
        ? 'The last response failed.'
        : 'There is no Review report yet.'
  return (
    <>
      <Text size="xs">
        {reason}{' '}
        <a className="underline" href={`#review-retry-${conversation.id}`}>
          Re-run Review
        </a>
      </Text>
      <div id={`review-retry-${conversation.id}`} className="w-full">
        <RetrySummary
          conversation={conversation}
          mode="resume"
          actionLabel="Re-run review"
          disabled={busy}
          modelBlocked={modelBlocked}
          registerRetryCommand
          onRun={retry}
        />
      </div>
    </>
  )
}

interface ReviewCompletionProps {
  conversation: Conversation
  workItem: WorkItemData
  active: boolean
  modelBlocked: boolean
  action: ConversationActionState
}

function ReviewChangeDialog({
  open,
  owner,
  conversation,
  workItem,
  reasons,
  onClose
}: {
  open: boolean
  owner: ComponentProps<typeof ChangeRequestDialog>['owner']
  conversation: Conversation
  workItem: WorkItemData
  reasons: ReturnType<typeof reviewChangeRequestReasons>
  onClose: () => void
}): React.JSX.Element | null {
  if (!open) return null
  const failedCheckNames = getReviewChecks(workItem.timeline)
    .filter((check) => check.status === 'failed')
    .map((check) => check.check.name)
  return (
    <ChangeRequestDialog
      owner={owner}
      reviewTarget={conversation.reviewRun?.profile.target ?? conversation.target}
      reasons={reasons}
      failedCheckNames={failedCheckNames}
      onClose={onClose}
    />
  )
}

function useReviewState({ conversation, workItem, action }: ReviewCompletionProps): {
  completion: ReturnType<typeof useReviewCompletion>
  draftOwner: ComponentProps<typeof ChangeRequestDialog>['owner']
  status: ReturnType<typeof useChangeRequestStatus>
  reasons: ReturnType<typeof reviewChangeRequestReasons>
  retry: (expectedTurnId: string | null) => Promise<unknown>
} {
  const completion = useReviewCompletion(conversation.id, workItem, action)
  const draftOwner = useMemo(
    () => ({
      conversationId: conversation.id,
      projectId: workItem.projectId,
      workItemId: workItem.id,
      title: `${workItem.name} - Change request`
    }),
    [conversation.id, workItem.projectId, workItem.id, workItem.name]
  )
  const status = useChangeRequestStatus(draftOwner)
  const reasons = reviewChangeRequestReasons(conversation, workItem, completion.pullRequestConflict)
  const retry = (expectedTurnId: string | null): Promise<unknown> =>
    action.run({ action: 'retryReview', conversationId: conversation.id, expectedTurnId })
  return { completion, draftOwner, status, reasons, retry }
}

function ReviewCompletion(props: ReviewCompletionProps): React.JSX.Element {
  const { conversation, workItem, active, modelBlocked, action } = props
  const [dialogOpen, setDialogOpen] = useState(false)
  const { completion, draftOwner, status, reasons, retry } = useReviewState(props)
  return (
    <>
      {completion.remoteError && (
        <GitHubLookupError error={completion.remoteError} onRetry={completion.refresh} />
      )}
      <ReviewVerdictStatus outcome={currentVerdict(workItem, conversation)?.outcome} />
      <DraftStatusIndicator hasDraft={status.hasDraft} drafting={status.drafting} />
      <ReviewActionButtons
        conversation={conversation}
        active={active}
        busy={action.busy}
        drafting={status.drafting}
        canRequestChanges={reasons.length > 0}
        modelBlocked={modelBlocked}
        completion={completion}
        workItem={workItem}
        onRetry={retry}
        onRequestChanges={() => setDialogOpen(true)}
      />
      <ReviewStatus
        conversation={conversation}
        active={active}
        busy={action.busy || status.drafting}
        modelBlocked={modelBlocked}
        retry={retry}
      />
      <ReviewChangeDialog
        open={dialogOpen}
        owner={draftOwner}
        conversation={conversation}
        workItem={workItem}
        reasons={reasons}
        onClose={() => setDialogOpen(false)}
      />
    </>
  )
}

export function ReviewActions({
  conversation,
  workItem,
  active,
  modelBlocked,
  onError
}: {
  conversation: Conversation
  workItem: WorkItemData
  active: boolean
  modelBlocked: boolean
  onError: ReportError
}): React.JSX.Element | null {
  const action = useConversationAction(onError)
  if (getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !== 'review') return null
  return (
    <Stack align="center" gap="xs" className="py-2">
      <ReviewCompletion
        conversation={conversation}
        workItem={workItem}
        active={active}
        modelBlocked={modelBlocked}
        action={action}
      />
    </Stack>
  )
}
