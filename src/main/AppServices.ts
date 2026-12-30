import type { ActiveWorkRegistry } from './activeWork/ActiveWorkRegistry.ts'
import type { AgentRunSlot } from './AgentRunSlot.ts'
import type { OperationReceipts } from './operations/OperationReceipts.ts'
import type { PersistenceService } from './persistence/PersistenceService.ts'
import type { ProjectService } from './projects/ProjectService.ts'
import type { ProviderManager } from './providers/ProviderManager.ts'
import type { SettingsStore } from './settings/SettingsStore.ts'
import type { TrustedIpc } from './TrustedIpc.ts'

/** What the application starts first and the features build on. */
export interface AppServices {
  ipc: TrustedIpc
  /** The folder in which the application keeps its data. */
  directory: string
  persistence: PersistenceService
  projects: ProjectService
  settings: SettingsStore
  providers: ProviderManager
  runs: AgentRunSlot
  activeWork: ActiveWorkRegistry
  operations: OperationReceipts
}
