import type { Conversation } from '../../../shared/conversations.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import { getAcceptedPlans, getCurrentAcceptedPlan } from '../../../shared/workItems/planning.ts'
import {
  getCurrentWorkItemTimeline,
  latestTimelineEntry
} from '../../../shared/workItems/workItemTimeline.ts'
import type { SavedState } from '../../persistence/SavedState.ts'
import { currentBranch, headCommit } from '../../repository/git.ts'
import { filesInTreeDiff, snapshotTree } from '../../repository/workspaceChanges.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import { continuationTurns } from '../continuationRecords.ts'
import type { TurnRequest } from '../TurnRequest.ts'

/** What keeps a Stage intact while its session is compacted or replaced. */
export type StageContinuity = Required<Pick<TurnRequest, 'stageRecord' | 'validateContext'>>

interface WorkspaceProgress {
  baseCommit: string
  head: string
  changedFiles: string[]
  changedFileCount: number
}

/** The files listed for a new session, which can list the rest with Git. */
const listedFilesMax = 200

export function planningContinuity(
  store: SavedState,
  item: WorkItemData,
  conversation: Conversation
): StageContinuity {
  return {
    validateContext: async () => {
      if ((await store.item(item.id)).executionInput?.id !== item.executionInput?.id)
        throw new UserFacingError(
          'The accepted Idea input changed before the Turn could start. Send it again.'
        )
    },
    stageRecord: async () => {
      const { name, description, timeline } = await store.item(item.id)
      const current = getCurrentWorkItemTimeline(timeline)
      const accepted = getAcceptedPlans({ timeline: current }).at(-1)
      const latestPlan = continuationTurns(conversation.turns).findLast(
        ({ implementationPlan }) => implementationPlan
      )
      return JSON.stringify({
        stage: 'planning',
        workItem: { name, description },
        difficultyEstimate: latestTimelineEntry(current, 'planning_started')?.payload,
        acceptedPlan: accepted
          ? {
              version: accepted.version,
              proposedInTurn: accepted.proposalId,
              // The latest plan is always among the records.
              content: latestPlan?.id === accepted.proposalId ? undefined : accepted.content
            }
          : null
      })
    }
  }
}

/** Continues a Run in its Workspace, whose branch may only be left by a choice of the user. */
export async function implementationContinuity(
  store: SavedState,
  item: WorkItemData,
  runId: string,
  cwd: string,
  requestedBranch?: string
): Promise<StageContinuity> {
  const plan = getCurrentAcceptedPlan(item)
  const branch = await currentBranch(cwd)
  return {
    validateContext: async () => {
      const current = await store.item(item.id)
      const run = current.implementationRuns.at(-1)
      if (run?.id !== runId || run.finishedAt || getCurrentAcceptedPlan(current) !== plan)
        throw new UserFacingError(
          'The Implementation Run or its accepted plan changed before the Turn could start. Retry it.'
        )
      if ((await currentBranch(cwd)) !== branch)
        throw new UserFacingError(
          `The Workspace left the branch ${branch || '(none)'} before the Turn could start. Check the Workspace, then retry.`
        )
    },
    stageRecord: async () => {
      const { workspace } = await store.item(item.id)
      if (!workspace) throw new UserFacingError('Work Item Workspace is unavailable.')
      const allowed = [workspace.branch, requestedBranch, ...(workspace.approvedBranches ?? [])]
      if (!allowed.includes(branch))
        throw new UserFacingError(
          `The agent session was lost while the Workspace was on ${branch || 'no branch'}. Return to ${workspace.branch}, then retry, or select ${branch || 'a branch'} and send a message to continue there.`
        )
      return JSON.stringify({
        stage: 'implementation',
        run: runId,
        acceptedPlan: plan,
        workspace: {
          branch,
          primaryBranch: workspace.branch,
          ...(await workspaceProgress(cwd, workspace.baseCommit))
        }
      })
    }
  }
}

/** What Git shows of the work so far, whatever the lost session claimed. */
export async function workspaceProgress(
  cwd: string,
  baseCommit: string
): Promise<WorkspaceProgress> {
  const [head, tree] = await Promise.all([headCommit(cwd), snapshotTree(cwd)])
  const files = await filesInTreeDiff(cwd, tree, baseCommit)
  return {
    baseCommit,
    head,
    changedFiles: files.slice(0, listedFilesMax),
    changedFileCount: files.length
  }
}
