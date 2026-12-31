import { useMemo, useState } from 'react'
import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitPullRequestIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import { getReviewChecks, reviewChangeRequestReasons } from '../../../../../shared/workItems/review'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import { GitHubPullRequestPanel } from '../../../integrations/github/GitHubWorkItem'
import { connectedGitHubBinding, useGitHubResource } from '../../../integrations/github/useGitHub'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import { projectStore } from '../../workbench/entityStores'
import { useEntity } from '../../workbench/useEntityStore'
import { useOpenPlace } from '../../navigation/placeContext'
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

function ReviewFinishButton({
  conversation,
  active,
  busy,
  primary,
  delivery,
  connected,
  checking,
  error,
  workItem,
  finish
}: {
  conversation: Conversation
  active: boolean
  busy: boolean
  primary: boolean
  delivery: 'local' | 'github' | undefined
  connected: boolean
  checking: boolean
  error: string | null
  workItem: WorkItemData
  finish: () => Promise<void>
}): React.JSX.Element {
  const openPlace = useOpenPlace()
  const setup = !delivery || (delivery === 'github' && !connected && !checking && !error)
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
        active ||
        busy ||
        checking ||
        !!error ||
        (!setup &&
          (conversation.turns.at(-1)?.status !== 'completed' ||
            conversation.turns.at(-1)?.runId !== conversation.reviewRun?.id))
      }
      rightSection={
        delivery === 'github' ? <GitPullRequestIcon aria-hidden /> : <ArrowRightIcon aria-hidden />
      }
      onClick={() =>
        setup
          ? void openPlace({
              kind: 'projectSettings',
              projectId: workItem.projectId,
              section: delivery ? 'github' : 'delivery'
            })
          : void finish()
      }
    >
      {!delivery
        ? 'Choose delivery'
        : checking
          ? 'Checking GitHub…'
          : setup
            ? 'Set up pull requests'
            : delivery === 'github'
              ? 'Prepare pull request…'
              : `Merge into ${workItem.workspace?.sourceBranch ?? 'source branch'}…`}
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
  delivery,
  connected,
  checking,
  error,
  workItem,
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
  delivery: 'local' | 'github' | undefined
  connected: boolean
  checking: boolean
  error: string | null
  workItem: WorkItemData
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
        delivery={delivery}
        connected={connected}
        checking={checking}
        error={error}
        workItem={workItem}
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
  const { delivery, connected, checking, pullRequestConflict, finish, remoteError, refresh } =
    useReviewCompletion(conversation.id, workItem, action)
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
  const needsReport =
    conversation.turns.at(-1)?.status !== 'completed' ||
    conversation.turns.at(-1)?.runId !== conversation.reviewRun?.id
  const retry = (expectedTurnId: string | null): Promise<unknown> =>
    action.run({ action: 'retryReview', conversationId: conversation.id, expectedTurnId })

  return (
    <>
      {remoteError && (
        <Text role="alert" className="text-danger">
          Could not check GitHub: {remoteError}.{' '}
          <button type="button" className="underline" onClick={refresh}>
            Try again
          </button>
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
        delivery={delivery}
        connected={connected}
        checking={checking}
        error={remoteError}
        workItem={workItem}
        onRetry={retry}
        onFinish={finish}
        onRequestChanges={() => setDialogOpen(true)}
      />
      {active ? (
        <Text size="xs">Review is running. Wait for it to finish.</Text>
      ) : (
        needsReport && (
          <Text size="xs">
            {interrupted
              ? conversation.turns.at(-1)?.status === 'failed'
                ? 'The last response failed.'
                : 'The last response was stopped.'
              : 'There is no Review report yet.'}{' '}
            <a className="underline" href={`#review-retry-${conversation.id}`}>
              Re-run Review
            </a>
          </Text>
        )
      )}
      {!active && needsReport && (
        <div id={`review-retry-${conversation.id}`} className="w-full">
          <RetrySummary
            conversation={conversation}
            mode="resume"
            actionLabel="Re-run review"
            disabled={action.busy || status.drafting}
            modelBlocked={modelBlocked}
            registerRetryCommand
            onRun={retry}
          />
        </div>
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
