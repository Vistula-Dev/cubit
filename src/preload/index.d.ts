import type { ProviderAPI } from '../shared/providers'
import type { RunAPI } from '../shared/runs'
import type { PersistedAppState, PersistenceResult } from '../main/persistence/PersistenceService'
import type { ProjectAPI } from '../shared/projects'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: PersistedAppState) => Promise<PersistenceResult<void>>
  }
  projects: ProjectAPI
  providers: ProviderAPI
  runs: RunAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
