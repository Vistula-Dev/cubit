import { useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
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
import { useEntity, useEntityList } from '../../components/workbench/useEntityStore'
import type { WorkItem } from '../../models/WorkItem'
import { useTrackedRequest } from '../../utils/useTrackedRequest'
import type { GitHubWorkItemScope } from './useGitHubWorkItem'

/** The opened change request and what on GitHub it is about. */
export interface OpenedRepair {
  review: Conversation
  workItem: WorkItem
  reason: ReviewChangeRequestReason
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

function instruction(problem: GitHubPullRequestProblem, pr: GitHubPullRequest): string {
  return problem.kind === 'check'
    ? 'Fix the failed GitHub check described in the attached quote.'
    : `Resolve the merge conflicts with ${pr.baseBranch} in the files listed in the attached quote.`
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
  const review = useEntityList(conversationStore).find(
    ({ workItemId, purpose }) => workItemId === scope.workItemId && purpose === 'review'
  )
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
      await getChangeRequestController(changeRequestOwner(review.id, workItem)).attach(
        described.context,
        instruction(problem, pr)
      )
    }
    const reason =
      problem?.kind === 'check'
        ? 'pullRequestCheck'
        : pr.mergeState === 'behind'
          ? 'pullRequestBehind'
          : 'pullRequestConflict'
    setOpened({ review: read.conversation, workItem, reason })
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
