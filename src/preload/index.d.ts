import { ElectronAPI } from '@electron-toolkit/preload'
import type { PersistedAppState, PersistenceResult } from '../main/persistence/PersistenceService'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: PersistedAppState) => Promise<PersistenceResult<void>>
  }
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: AppApi
  }
}
