import type { AgentRunAPI } from '../shared/agentRuns'
import type { ProviderAPI } from '../shared/providers'
import type { RunAPI } from '../shared/runs'
import type { PersistedAppState, PersistenceResult } from '../main/persistence/PersistenceService'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: PersistedAppState) => Promise<PersistenceResult<void>>
  }
  repository: {
    select: () => Promise<string | null>
    validate: (location: string) => Promise<string | null>
  }
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  runs: RunAPI
}

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: AppApi
  }
}
