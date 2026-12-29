import { useMemo, useState } from 'react'
import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitPullRequestIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import { getReviewChecks, reviewChangeRequestReasons } from '../../../../../shared/workItems/review'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import { GitHubPullRequestPanel } from '../../../integrations/github/GitHubWorkItem'
import { useGitHubResource } from '../../../integrations/github/useGitHub'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import type { ReportError } from '../useConversation'
import { useConversationAction, type ConversationActionState } from '../useConversationAction'
import { ChangeRequestDialog } from './ChangeRequestDialog'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetrySummary } from './RetrySummary'
import { ReviewOptions } from './ReviewChangesModal'
import { useChangeRequestStatus } from './useChangeRequestDraft'

function useReviewCompletion(
  conversationId: string,
  workItem: WorkItemData,
  { run }: ConversationActionState
): {
  remote: boolean | null
  remoteError: string | null
  pullRequestConflict: boolean
  finish: () => Promise<void>
} {
  const { reply } = useGitHubResource({ action: 'project', projectId: workItem.projectId })
  const bound = Boolean(reply?.ok && reply.binding)
  const { reply: workItemReply } = useGitHubResource(
    { action: 'syncWorkItem', projectId: workItem.projectId, workItemId: workItem.id },
    0,
    bound
  )
  const { show } = useSupportingPanel()
  const remote = reply?.ok ? reply.remotes.length > 0 : null
  const pullRequest = workItemReply?.pullRequest
  const pullRequestConflict = Boolean(
    pullRequest?.state === 'open' && pullRequest.mergeState === 'dirty'
  )
  const finish = async (): Promise<void> => {
    const completionReply = await run({
      action: remote ? 'finalizeReview' : 'completeReview',
      conversationId
    })
    if (completionReply && remote)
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
    remote,
    pullRequestConflict,
    finish,
    remoteError: reply && !reply.ok ? reply.error : null
  }
}

function ReviewFinishButton({
  conversation,
  active,
  busy,
  primary,
  remote,
  finish
}: {
  conversation: Conversation
  active: boolean
  busy: boolean
  primary: boolean
  remote: boolean | null
  finish: () => Promise<void>
}): React.JSX.Element {
  return (
    <Button
      radius="xl"
      className={
        primary
          ? '!bg-foreground !px-3 !text-sm !text-background disabled:!opacity-50'
          : '!bg-background-secondary !px-3 !text-sm !text-foreground disabled:!opacity-50'
      }
      loading={busy}
      disabled={
        active || busy || remote === null || conversation.turns.at(-1)?.status !== 'completed'
      }
      rightSection={remote ? <GitPullRequestIcon aria-hidden /> : <ArrowRightIcon aria-hidden />}
      onClick={() => void finish()}
    >
      {remote === null
        ? 'Loading remote status'
        : remote
          ? 'Open PR details'
          : 'Accept and merge locally'}
    </Button>
  )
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

function ReviewActionButtons({
  conversation,
  active,
  busy,
  drafting,
  canRequestChanges,
  modelBlocked,
  remote,
  onRetry,
  onFinish,
  onRequestChanges
}: {
  conversation: Conversation
  active: boolean
  busy: boolean
  drafting: boolean
  canRequestChanges: boolean
  modelBlocked: boolean
  remote: boolean | null
  onRetry: (expectedTurnId: string | null) => Promise<unknown>
  onFinish: () => Promise<void>
  onRequestChanges: () => void
}): React.JSX.Element {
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
        remote={remote}
        finish={onFinish}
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

function ReviewCompletion({
  conversation,
  workItem,
  active,
  modelBlocked,
  action
}: {
  conversation: Conversation
  workItem: WorkItemData
  active: boolean
  modelBlocked: boolean
  action: ConversationActionState
}): React.JSX.Element {
  const [dialogOpen, setDialogOpen] = useState(false)
  const { remote, pullRequestConflict, finish, remoteError } = useReviewCompletion(
    conversation.id,
    workItem,
    action
  )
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
  const failedCheckNames = getReviewChecks(workItem.timeline)
    .filter((check) => check.status === 'failed')
    .map((check) => check.check.name)
  const reasons = reviewChangeRequestReasons(conversation, workItem.timeline, pullRequestConflict)

  const interrupted = ['failed', 'interrupted'].includes(conversation.turns.at(-1)?.status ?? '')
  const retry = (expectedTurnId: string | null): Promise<unknown> =>
    action.run({ action: 'retryReview', conversationId: conversation.id, expectedTurnId })

  return (
    <>
      {remoteError && (
        <Text role="alert" className="text-danger">
          {remoteError}
        </Text>
      )}
      <DraftStatusIndicator hasDraft={status.hasDraft} drafting={status.drafting} />
      <ReviewActionButtons
        conversation={conversation}
        active={active}
        busy={action.busy}
        drafting={status.drafting}
        canRequestChanges={reasons.length > 0}
        modelBlocked={modelBlocked}
        remote={remote}
        onRetry={retry}
        onFinish={finish}
        onRequestChanges={() => setDialogOpen(true)}
      />
      {!active && interrupted && (
        <RetrySummary
          conversation={conversation}
          mode="resume"
          actionLabel="Re-run review"
          disabled={action.busy || status.drafting}
          modelBlocked={modelBlocked}
          registerRetryCommand
          onRun={retry}
        />
      )}
      {dialogOpen && (
        <ChangeRequestDialog
          owner={draftOwner}
          reviewTarget={conversation.reviewRun?.profile.target ?? conversation.target}
          reasons={reasons}
          failedCheckNames={failedCheckNames}
          onClose={() => setDialogOpen(false)}
        />
      )}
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
