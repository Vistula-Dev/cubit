import { reviewNeedsImplementationChanges } from '../../../../shared/review'
import { ReviewOptions } from './ReviewChangesModal'
import { useState } from 'react'
import { Button, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitPullRequestIcon } from '@phosphor-icons/react'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItemData } from '../../../../shared/projects'
import { getWorkItemLifecycle } from '../../../../shared/workItemLifecycle'
import { ConversationActionGroup } from './ConversationActionGroup'
import { GitHubPullRequestPanel } from '../../integrations/github/GitHubWorkItem'
import { useGitHubResource } from '../../integrations/github/useGitHub'
import { useSupportingPanel } from '../workspace/supportingPanelContext'

function useReviewActions(conversation: Conversation): {
  busy: boolean
  error: string | null
  run: (action: 'prepareReview' | 'completeReview' | 'retryReview') => Promise<boolean>
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (
    action: 'prepareReview' | 'completeReview' | 'retryReview'
  ): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      const reply = await window.api.conversations.request({
        action,
        conversationId: conversation.id
      })
      if (!reply.ok) throw new Error(reply.error)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Review action failed.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function useReviewCompletion(
  workItem: WorkItemData,
  controls: ReturnType<typeof useReviewActions>
): { remote: boolean | null; remoteError: string | null; finish: () => Promise<void> } {
  const { reply } = useGitHubResource({ action: 'project', projectId: workItem.projectId })
  const { show } = useSupportingPanel()
  const remote = reply?.ok ? reply.remotes.length > 0 : null
  const finish = async (): Promise<void> => {
    if ((await controls.run(remote ? 'prepareReview' : 'completeReview')) && remote)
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
  controls
}: {
  conversation: Conversation
  workItem: WorkItemData
  active: boolean
  controls: ReturnType<typeof useReviewActions>
}): React.JSX.Element {
  const { remote, finish, remoteError } = useReviewCompletion(workItem, controls)

  return (
    <>
      {remoteError && (
        <Text role="alert" className="text-danger">
          {remoteError}
        </Text>
      )}
      <ConversationActionGroup label="Review actions">
        <ReviewOptions
          conversationId={conversation.id}
          disabled={active || controls.busy}
          hasChanges={reviewNeedsImplementationChanges(conversation)}
          onRetry={() => void controls.run('retryReview')}
        />
        <ReviewFinishButton
          conversation={conversation}
          active={active}
          busy={controls.busy}
          remote={remote}
          finish={finish}
        />
      </ConversationActionGroup>
    </>
  )
}

export function ReviewActions({
  conversation,
  workItem,
  active
}: {
  conversation: Conversation
  workItem: WorkItemData
  active: boolean
}): React.JSX.Element | null {
  const controls = useReviewActions(conversation)
  if (getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !== 'review') return null
  return (
    <Stack align="center" gap="xs" className="py-2">
      <ReviewCompletion
        conversation={conversation}
        workItem={workItem}
        active={active}
        controls={controls}
      />
      {controls.error && (
        <Text role="alert" className="text-danger">
          {controls.error}
        </Text>
      )}
    </Stack>
  )
}
