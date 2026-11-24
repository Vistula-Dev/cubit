import type { AppUpdatesAPI } from '../shared/appUpdates'
import type { IdeaAPI } from '../shared/ideas'
import type { DiagnosticAPI } from '../shared/diagnostics'
import type { EditingAPI } from '../shared/editing'
import type { AgentRunAPI } from '../shared/agentRuns'
import type { IntegrationsAPI } from '../shared/integrations/contracts'
import type { SettingsAPI } from '../shared/settings'
import type { ProviderAPI } from '../shared/providers'
import type { ConversationAPI } from '../shared/conversations'
import type { ProjectAPI } from '../shared/projects'
import type { TerminalAPI } from '../shared/terminal'
import type { WorkspaceToolsAPI } from '../shared/workspaceTools'
import type { WorkspaceWindowAPI } from '../shared/workspaceWindows'

interface AppApi {
  appUpdates: AppUpdatesAPI
  diagnostics: DiagnosticAPI
  editing: EditingAPI
  ideas: IdeaAPI
  integrations: IntegrationsAPI
  settings: SettingsAPI
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  projects: ProjectAPI
  conversations: ConversationAPI
  terminal: TerminalAPI
  workspaceTools: WorkspaceToolsAPI
  workspace: WorkspaceWindowAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
