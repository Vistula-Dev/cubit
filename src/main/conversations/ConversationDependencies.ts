import type {
  AvailableModelTarget,
  Conversation,
  ConversationEvent,
  ConversationModelTarget,
  ConversationSkillsEvent
} from '../../shared/conversations.ts'
import type { DifficultyEstimate } from '../../shared/difficultyEstimate.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'

/** Everything a Conversation needs from the rest of the application. */
export interface ConversationDependencies {
  persistence: PersistenceService
  executionDirectory: (projectId: string) => Promise<string>
  workItemDirectory: (workItemId: string) => Promise<string>
  prepareWorkItemDirectory: (workItemId: string) => Promise<string>
  /** Checks the prerequisites of a Work Item and updates its linked task. */
  prepareWorkItemForExecution: (workItemId: string) => Promise<void>
  connect: ConnectRuntime
  targets: () => AvailableModelTarget[]
  defaultTarget: () => Conversation['target']
  preferredTarget: (
    key: 'git.commitMessageTarget' | 'ideas.discussionTarget'
  ) => Conversation['target']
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
  emitSkills: (event: ConversationSkillsEvent) => void
}
