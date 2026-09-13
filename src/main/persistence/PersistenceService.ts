import { join } from 'node:path'
import { AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  persistedAppStateSchema,
  type AppStateDocument,
  type PersistedAppState
} from './schemas'

export type { PersistenceError, PersistenceResult } from './AtomicJsonFile'
export type { PersistedAppState } from './schemas'

export class PersistenceService {
  private readonly stateFile: AtomicJsonFile<AppStateDocument>
  private saveQueue: Promise<void> = Promise.resolve()

  constructor(userDataPath: string) {
    this.stateFile = new AtomicJsonFile(
      join(userDataPath, 'persistence'),
      'app-state.json',
      appStateDocumentSchema,
      PERSISTENCE_SCHEMA_VERSION
    )
  }

  async load(): Promise<PersistenceResult<PersistedAppState>> {
    const result = await this.stateFile.read(this.emptyDocument())
    return result.ok
      ? { ok: true, value: { projects: result.value.projects, workItems: result.value.workItems } }
      : result
  }

  async save(state: PersistedAppState): Promise<PersistenceResult<void>> {
    const save = this.saveQueue.then(() => this.saveNow(state))
    this.saveQueue = save.then(
      () => undefined,
      () => undefined
    )
    return save
  }

  private async saveNow(state: PersistedAppState): Promise<PersistenceResult<void>> {
    if (!persistedAppStateSchema.safeParse(state).success) {
      return {
        ok: false,
        error: { code: 'invalid', message: 'Refusing to save invalid application state.' }
      }
    }
    return this.stateFile.write({ ...state, schemaVersion: PERSISTENCE_SCHEMA_VERSION })
  }

  private emptyDocument(): AppStateDocument {
    return { schemaVersion: PERSISTENCE_SCHEMA_VERSION, projects: [], workItems: [] }
  }
}
