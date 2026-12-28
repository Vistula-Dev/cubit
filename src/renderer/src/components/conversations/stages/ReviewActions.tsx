import { reviewNeedsImplementationChanges } from '../../../../../shared/workItems/review'
import { ReviewOptions } from './ReviewChangesModal'
import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitPullRequestIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../../shared/conversations'
import type { WorkItemData } from '../../../../../shared/projects'
import { getWorkItemLifecycle } from '../../../../../shared/workItems/workItemLifecycle'
import type { ReportError } from '../useConversation'
import { useConversationAction, type ConversationActionState } from '../useConversationAction'
import { ConversationActionGroup } from './ConversationActionGroup'
import { RetrySummary } from './RetrySummary'
import { GitHubPullRequestPanel } from '../../../integrations/github/GitHubWorkItem'
import { useGitHubResource } from '../../../integrations/github/useGitHub'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'

function useReviewCompletion(
  conversationId: string,
  workItem: WorkItemData,
  { run }: ConversationActionState
): { remote: boolean | null; remoteError: string | null; finish: () => Promise<void> } {
  const { reply } = useGitHubResource({ action: 'project', projectId: workItem.projectId })
  const { show } = useSupportingPanel()
  const remote = reply?.ok ? reply.remotes.length > 0 : null
  const finish = async (): Promise<void> => {
    const reply = await run({
      action: remote ? 'finalizeReview' : 'completeReview',
      conversationId
    })
    if (reply && remote)
      show({
        title: 'Pull request details',
        content: (
          <GitHubPullRequestPanel
            scope={{ projectId: workItem.projectId, workItemId: workItem.id }}
          />
        )
      })
  }
  return { remote, finish, remoteError: reply && !reply.ok ? reply.error : null }
}

function ReviewFinishButton({
  conversation,
  active,
  busy,
  remote,
  finish
}: {
  conversation: Conversation
  active: boolean
  busy: boolean
  remote: boolean | null
  finish: () => Promise<void>
}): React.JSX.Element {
  return (
    <Button
      radius="xl"
      className="!bg-foreground !px-3 !text-sm !text-background"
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
  const { remote, finish, remoteError } = useReviewCompletion(conversation.id, workItem, action)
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
      <ConversationActionGroup label="Review actions">
        <ReviewOptions
          conversation={conversation}
          disabled={active || action.busy}
          modelBlocked={modelBlocked}
          hasChanges={reviewNeedsImplementationChanges(conversation)}
          onRetry={retry}
        />
        <ReviewFinishButton
          conversation={conversation}
          active={active}
          busy={action.busy}
          remote={remote}
          finish={finish}
        />
      </ConversationActionGroup>
      {!active && interrupted && (
        <RetrySummary
          conversation={conversation}
          mode="resume"
          actionLabel="Re-run review"
          disabled={action.busy}
          modelBlocked={modelBlocked}
          registerRetryCommand
          onRun={retry}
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
