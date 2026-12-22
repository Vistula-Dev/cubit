import type { WorkItemData } from '../../shared/projects.ts'
import type { PersistenceError } from '../persistence/AtomicJsonFile.ts'
import type {
  PersistedAppState,
  PersistenceResult,
  PersistenceService
} from '../persistence/PersistenceService.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** Saved state access for workflows, which report failures by throwing. */
export class WorkItemStore {
  private readonly persistence: PersistenceService

  constructor(persistence: PersistenceService) {
    this.persistence = persistence
  }

  async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok) throw persistenceFailure(result.error)
    return result.value
  }

  async item(id: string): Promise<WorkItemData> {
    const item = (await this.state()).workItems.find((candidate) => candidate.id === id)
    if (!item) throw new UserFacingError('Work Item was not found.')
    return item
  }

  async save(
    change: (state: PersistedAppState) => PersistenceResult<PersistedAppState>
  ): Promise<void> {
    const saved = await this.persistence.update(change)
    if (!saved.ok) throw persistenceFailure(saved.error)
  }

  /** Replaces one Work Item, or does nothing if it was deleted in the meantime. */
  async change(id: string, change: (item: WorkItemData) => WorkItemData): Promise<void> {
    await this.save((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => (item.id === id ? change(item) : item))
      }
    }))
  }
}

function persistenceFailure(error: PersistenceError): UserFacingError {
  return new UserFacingError(error.message, { cause: 'cause' in error ? error.cause : undefined })
}

/** Rejects a saved-state change with a reason for the user. */
export function rejectChange(message: string): PersistenceResult<never> {
  return { ok: false, error: { code: 'invalid', message } }
}
