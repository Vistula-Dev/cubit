import type { ActiveWorkAPI } from './activeWork.ts'
import type { HistoryAPI } from './historyImport.ts'
import type { AppUpdatesAPI } from './appUpdates.ts'
import type { AttentionAPI } from './attention.ts'
import type { DraftsAPI } from './drafts.ts'
import type { LiveDraftsAPI } from './liveDrafts.ts'
import type { IdeaAPI } from './ideas/ideas.ts'
import type { DiagnosticAPI } from './diagnostics.ts'
import type { EditingAPI } from './editing.ts'
import type { IntegrationsAPI } from './integrations/contracts.ts'
import type { OperationsAPI } from './operationReceipt.ts'
import type { PerformanceAPI } from './performance.ts'
import type { SettingsAPI } from './settings.ts'
import type { ProviderAPI } from './providers.ts'
import type { ConversationAPI } from './conversations.ts'
import type { ProjectAPI } from './projects.ts'
import type { TerminalAPI } from './terminal.ts'
import type { WorkspaceToolsAPI } from './workspaceTools.ts'
import type { WorktreesAPI } from './worktrees.ts'
import type { WorkbenchWindowAPI } from './workbenchWindows.ts'

/** The complete API the preload script exposes as `window.api`. */
export interface AppApi {
  activeWork: ActiveWorkAPI
  appUpdates: AppUpdatesAPI
  attention: AttentionAPI
  diagnostics: DiagnosticAPI
  drafts: DraftsAPI
  liveDrafts: LiveDraftsAPI
  editing: EditingAPI
  ideas: IdeaAPI
  integrations: IntegrationsAPI
  operations: OperationsAPI
  settings: SettingsAPI
  performance: PerformanceAPI
  providers: ProviderAPI
  history: HistoryAPI
  projects: ProjectAPI
  conversations: ConversationAPI
  terminal: TerminalAPI
  workspaceTools: WorkspaceToolsAPI
  worktrees: WorktreesAPI
  workspace: WorkbenchWindowAPI
}
