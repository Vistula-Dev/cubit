import type { AgentRunAPI } from '../shared/agentRuns'
import type { ProviderAPI } from '../shared/providers'
import type { ConversationAPI } from '../shared/conversations'
import type { ProjectAPI } from '../shared/projects'
import type { TerminalAPI } from '../shared/terminal'
import type { WorkspaceWindowAPI } from '../shared/workspaceWindows'

interface AppApi {
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  projects: ProjectAPI
  conversations: ConversationAPI
  terminal: TerminalAPI
  workspace: WorkspaceWindowAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
