import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/modelTargets.ts'
import type {
  Conversation,
  ConversationEvent,
  ConversationSkillsEvent,
  ConversationStreamEvent
} from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { DifficultyEstimate } from '../../shared/workItems/difficultyEstimate.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'

/** Everything a Conversation needs from the rest of the application. */
export interface ConversationDependencies {
  persistence: PersistenceService
  executionDirectory: (projectId: string) => Promise<string>
  workItemDirectory: (workItemId: string) => Promise<string>
  prepareWorkItemDirectory: (workItemId: string) => Promise<string>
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
  emit: (event: ConversationEvent) => void
  emitStream: (event: ConversationStreamEvent) => void
  emitSkills: (event: ConversationSkillsEvent) => void
  emitPublicationChanged?: () => void
  /** Whether the Work Item's linked pull request currently has merge conflicts. */
  hasPullRequestConflict?: (item: WorkItemData) => Promise<boolean>
}
