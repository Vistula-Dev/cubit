import { join } from 'node:path'
import { AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  persistedAppStateSchema,
  rendererAppStateSchema,
  type AppStateDocument,
  type PersistedAppState
} from './schemas'

export type { PersistenceError, PersistenceResult } from './AtomicJsonFile'
export type { PersistedAppState } from './schemas'
export type { RendererAppState } from './schemas'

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
    return result.ok ? { ok: true, value: result.value } : result
  }

  async save(state: PersistedAppState): Promise<PersistenceResult<void>> {
    return this.enqueue(() => this.saveNow(state))
  }

  async update(
    change: (state: PersistedAppState) => PersistenceResult<PersistedAppState>
  ): Promise<PersistenceResult<void>> {
    return this.enqueue(async () => {
      const current = await this.load()
      if (!current.ok) return current
      const next = change(current.value)
      return next.ok ? this.saveNow(next.value) : next
    })
  }

  async saveRendererState(state: unknown): Promise<PersistenceResult<void>> {
    const parsed = rendererAppStateSchema.safeParse(state)
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'invalid', message: 'Refusing to save invalid application state.' }
      }
    }
    return this.update((current) => {
      const repositories = new Map(
        current.projects.map(({ id, repositoryLocation }) => [id, repositoryLocation])
      )
      if (
        parsed.data.projects.some(
          ({ id, repositoryLocation }) => repositories.get(id) !== repositoryLocation
        )
      ) {
        return {
          ok: false,
          error: {
            code: 'invalid',
            message: 'Project repositories can only be set during creation.'
          }
        }
      }
      const projectIds = new Set(parsed.data.projects.map(({ id }) => id))
      return {
        ok: true,
        value: {
          ...parsed.data,
          conversations: current.conversations.filter(({ projectId }) => projectIds.has(projectId))
        }
      }
    })
  }

  private async enqueue(
    operation: () => Promise<PersistenceResult<void>>
  ): Promise<PersistenceResult<void>> {
    const save = this.saveQueue.then(operation)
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
    return {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      projects: [],
      workItems: [],
      conversations: []
    }
  }
}
