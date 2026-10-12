import type { AgentRunAPI } from '../shared/agentRuns'
import type { ProviderAPI } from '../shared/providers'
import type { ConversationAPI } from '../shared/conversations'
import type { ProjectAPI } from '../shared/projects'
import type { TerminalAPI } from '../shared/terminal'
import type { WorkspaceToolsAPI } from '../shared/workspaceTools'

interface AppApi {
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  projects: ProjectAPI
  conversations: ConversationAPI
  terminal: TerminalAPI
  workspaceTools: WorkspaceToolsAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
