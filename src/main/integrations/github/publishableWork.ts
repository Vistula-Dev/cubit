import type { ConversationRecord } from '../../../shared/conversations.ts'
import type { GitHubBinding } from '../../../shared/integrations/github/contracts.ts'
import type { Project, WorkItemData, WorkItemWorkspace } from '../../../shared/projects.ts'
import type { Run } from '../../../shared/workItems/runs.ts'
import {
  latestTimelineEntry,
  type WorkItemTimelineEntry
} from '../../../shared/workItems/workItemTimeline.ts'
import { publicationDescription } from '../taskSources/publicationDescription.ts'
import type { GitHubWorkspace } from './GitHubWorkspace.ts'
import type { PullRequestSummaryInput } from './pullRequestDescription.ts'

type TimelineEntry<Type extends WorkItemTimelineEntry['type']> = Extract<
  WorkItemTimelineEntry,
  { type: Type }
>

/** The latest Review of a Work Item and whether publication has to wait for it. */
interface ReviewEvidence {
  run: Run | undefined
  prepared: TimelineEntry<'review_prepared'> | undefined
  conversation: ConversationRecord | undefined
  required: boolean
  /** The commit that a successful Review covers. */
  reviewedCommit: string | null
}

/** A Work Item whose accepted implementation is what its branch contains. */
export interface PublishableWork {
  project: Project
  item: WorkItemData
  workspace: WorkItemWorkspace
  binding: GitHubBinding
  accepted: TimelineEntry<'implementation_accepted'>
  review: ReviewEvidence
  implementation: ConversationRecord | undefined
  branch: Awaited<ReturnType<GitHubWorkspace['inspect']>>
}

export function reviewEvidence(
  item: WorkItemData,
  conversations: ConversationRecord[]
): ReviewEvidence {
  const run = item.reviewRuns.at(-1)
  const prepared = latestTimelineEntry(item.timeline, 'review_prepared')
  const conversation = conversations.find(
    ({ workItemId, purpose }) => workItemId === item.id && purpose === 'review'
  )
  const current =
    prepared !== undefined &&
    run?.status === 'completed' &&
    prepared.agentRunId === run.id &&
    run.stageResult?.acceptedAt === prepared.timestamp &&
    conversation?.turns.at(-1)?.id === run.turnId
  return {
    run,
    prepared,
    conversation,
    required: item.assistanceMode && !current,
    reviewedCommit: current ? prepared.payload.commit : null
  }
}

function transcript(
  conversation: ConversationRecord | undefined,
  runId: string | undefined
): string {
  return (conversation?.turns ?? [])
    .filter((turn) => turn.runId === runId)
    .flatMap(({ messages }) => messages.map(({ role, content }) => `${role}: ${content}`))
    .join('\n\n')
}

export async function summaryInput(work: PublishableWork): Promise<PullRequestSummaryInput> {
  const { item, accepted, review, implementation } = work
  return {
    projectId: item.projectId,
    target: review.run?.profile.target ?? item.implementationRuns.at(-1)?.profile.target ?? null,
    workItemName: item.name,
    workItemDescription: await publicationDescription(item.description),
    implementation:
      transcript(implementation, accepted.agentRunId) || accepted.payload?.output || '',
    review: transcript(review.conversation, review.run?.id) || review.prepared?.payload.output || ''
  }
}
