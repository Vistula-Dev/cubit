import type { WorkItemRuns } from '../../workItems/WorkItemRuns.ts'
import type { ConnectRuntime } from '../../providers/RuntimeConnection.ts'
import type { SavedState } from '../../persistence/SavedState.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import type { ConversationDirectories } from '../ConversationDirectories.ts'
import type { ConversationMethods } from '../ConversationMethods.ts'
import type { ConversationSessions } from '../ConversationSessions.ts'
import type { ModelTargets } from '../ModelTargets.ts'
import type { TurnDiffs } from '../TurnDiffs.ts'

/** The collaborators shared by everything that starts Turns. */
export interface WorkflowContext {
  dependencies: ConversationDependencies
  store: SavedState
  sessions: ConversationSessions
  directories: ConversationDirectories
  models: ModelTargets
  methods: ConversationMethods
  runs: WorkItemRuns
  diffs: TurnDiffs
}

/** The part of it that Idea generation shares. */
export type GenerationContext = Pick<
  WorkflowContext,
  'sessions' | 'directories' | 'models' | 'methods'
> & { connect: ConnectRuntime }
