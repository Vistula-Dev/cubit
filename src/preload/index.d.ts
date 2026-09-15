import type { ProviderAPI } from '../shared/providers'
import type { ConversationAPI } from '../shared/conversations'
import type {
  PersistedAppState,
  PersistenceResult,
  RendererAppState
} from '../main/persistence/PersistenceService'
import type { ProjectAPI } from '../shared/projects'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: RendererAppState) => Promise<PersistenceResult<void>>
  }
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
