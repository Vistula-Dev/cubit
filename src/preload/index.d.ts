import type { ProviderAPI } from '../shared/providers'
import type { ConversationAPI } from '../shared/conversations'
import type { ProjectAPI } from '../shared/projects'

interface AppApi {
  projects: ProjectAPI
  providers: ProviderAPI
  conversations: ConversationAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
