import type { SavedVersions } from '../../workItems/SavedVersions.ts'
import type { WorkItemRuns } from '../../workItems/WorkItemRuns.ts'
import type { SavedState } from '../../persistence/SavedState.ts'
import type { CheckoutGuard } from '../CheckoutGuard.ts'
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
  checkouts: CheckoutGuard
  savedVersions: SavedVersions
}
