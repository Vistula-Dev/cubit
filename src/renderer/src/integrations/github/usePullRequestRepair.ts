import { useState, useSyncExternalStore } from 'react'
import type { Conversation, ConversationSummary } from '../../../../shared/conversations'
import type {
  GitHubPullRequest,
  GitHubPullRequestProblem
} from '../../../../shared/integrations/github/contracts'
import type { ReviewChangeRequestReason } from '../../../../shared/workItems/review'
import {
  changeRequestOwner,
  getChangeRequestController
} from '../../components/conversations/stages/useChangeRequestDraft'
import { conversationStore, workItemStore } from '../../components/workbench/entityStores'
import { useEntity } from '../../components/workbench/useEntityStore'
import type { WorkItem } from '../../models/WorkItem'
import { useTrackedRequest } from '../../utils/useTrackedRequest'
import type { GitHubWorkItemScope } from './useGitHubWorkItem'

/** The opened change request, and the reason of the problem that the user chose. */
export interface OpenedRepair {
  review: Conversation
  workItem: WorkItem
  reason: ReviewChangeRequestReason | null
}

export interface PullRequestRepair {
  /** Why no change can be requested now. */
  blocked: string | null
  /** The problem whose details are being read. */
  pending: GitHubPullRequestProblem | null
  busy: boolean
  error: string | null
  opened: OpenedRepair | null
  /** Opens the change request with the problem attached. Sends nothing. */
  fix: (problem: GitHubPullRequestProblem) => void
  /** Opens the change request as it is. */
  requestChanges: () => void
  close: () => void
}

/** Says nothing that only GitHub knows, because that belongs inside the quote. */
function instruction(problem: GitHubPullRequestProblem, pr: GitHubPullRequest): string {
  return problem.kind === 'check'
    ? 'Fix every failed GitHub check that is attached as a quote.'
    : `Resolve the merge conflicts with ${pr.baseBranch}.`
}

const problemReasons = {
  check: 'pullRequestCheck',
  conflict: 'pullRequestConflict'
} as const satisfies Record<GitHubPullRequestProblem['kind'], ReviewChangeRequestReason>

/** The Review of a Work Item. Changes of other Conversations do not draw the caller again. */
function useReviewSummary(workItemId: string): ConversationSummary | undefined {
  const snapshot = (): ConversationSummary | undefined =>
    conversationStore
      .getSnapshot()
      .find((item) => item.workItemId === workItemId && item.purpose === 'review')
  return useSyncExternalStore(conversationStore.subscribe, snapshot)
}

/** Lets the user send a problem of a pull request back to Implementation through its Review. */
export function usePullRequestRepair(
  scope: GitHubWorkItemScope,
  pr: GitHubPullRequest
): PullRequestRepair {
  const { busy, error, track } = useTrackedRequest()
  const [pending, setPending] = useState<GitHubPullRequestProblem | null>(null)
  const [opened, setOpened] = useState<OpenedRepair | null>(null)
  const workItem = useEntity(workItemStore, scope.workItemId)
  const review = useReviewSummary(scope.workItemId)
  const blocked =
    workItem?.lifecycleState !== 'review'
      ? 'Accept the implementation before requesting changes.'
      : review?.status !== 'completed'
        ? 'Finish the Review before requesting changes.'
        : null

  const open = async (problem: GitHubPullRequestProblem | null): Promise<void> => {
    if (!review || !workItem) return
    const read = await track(() =>
      window.api.conversations.request({ action: 'read', conversationId: review.id })
    )
    if (!read?.conversation) return
    if (problem) {
      const described = await track(() =>
        window.api.integrations.github.request({ action: 'describeProblem', ...scope, problem })
      )
      if (!described) return
      // Reading a log takes time, in which a request could have been sent from elsewhere.
      if (workItemStore.get(workItem.id)?.lifecycleState !== 'review') return
      await getChangeRequestController(changeRequestOwner(review.id, workItem)).attach(
        described.context,
        instruction(problem, pr)
      )
    }
    setOpened({
      review: read.conversation,
      workItem,
      reason: problem && problemReasons[problem.kind]
    })
  }
  const start = (problem: GitHubPullRequestProblem | null): void => {
    setPending(problem)
    void open(problem).finally(() => setPending(null))
  }
  return {
    blocked,
    pending,
    busy,
    error,
    opened,
    fix: start,
    requestChanges: () => start(null),
    close: () => setOpened(null)
  }
}
