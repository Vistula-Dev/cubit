import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/modelTargets.ts'
import type {
  Conversation,
  ConversationEvent,
  ConversationSkillsEvent,
  ConversationStreamEvent
} from '../../shared/conversations.ts'
import type { GitHubPullRequest } from '../../shared/integrations/github/contracts.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { DifficultyEstimate } from '../../shared/workItems/difficultyEstimate.ts'
import type { RunWork } from '../AgentRunSlot.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'
import type { BeforeSave } from './workflows/commitWorkspace.ts'

/** Everything a Conversation needs from the rest of the application. */
export interface ConversationDependencies {
  persistence: PersistenceService
  executionDirectory: (projectId: string) => Promise<string>
  workItemDirectory: (workItemId: string) => Promise<string>
  /** Like `workItemDirectory`, but whatever the worktree has checked out. */
  locateWorkItemDirectory: (workItemId: string) => Promise<string>
  prepareWorkItemDirectory: (
    workItemId: string,
    target?: ConversationModelTarget
  ) => Promise<string>
  /** Updates the linked task and checks prerequisites, which needs an existing Workspace. */
  prepareWorkItemForExecution: (workItemId: string) => Promise<void>
  connect: ConnectRuntime
  targets: () => AvailableModelTarget[]
  defaultTarget: () => Conversation['target']
  preferredTarget: (
    key: 'git.commitMessageTarget' | 'ideas.discussionTarget'
  ) => Conversation['target']
  /** Whether generated commit messages lose text that credits an agent. */
  removeAgentCredits: () => boolean
  /** Optional check that can refuse a workspace save or commit with a reason. */
  beforeSave?: BeforeSave
  estimateDifficulty: (
    input: {
      cwd: string
      workItemName: string
      workItemDescription: string
      workItemId: string
      runId: string
      target: ConversationModelTarget
    },
    signal: AbortSignal
  ) => Promise<DifficultyEstimate>
  claimRun: (runId: string) => void
  releaseRun: (runId: string) => void
  /** Says what a claimed Run is doing from now on. */
  describeRun: (runId: string, read: () => RunWork) => void
  /** Runs when `ConversationService.activeWork` may have changed. */
  activeWorkChanged: () => void
  emit: (event: ConversationEvent) => void
  emitStream: (event: ConversationStreamEvent) => void
  emitSkills: (event: ConversationSkillsEvent) => void
  emitPublicationChanged?: () => void
  /** The open pull request of the Work Item as GitHub last described it. */
  openPullRequest?: (item: WorkItemData) => Promise<Pick<GitHubPullRequest, 'mergeState'> | null>
  verifyPullRequestConnection?: (projectId: string) => Promise<void>
}
