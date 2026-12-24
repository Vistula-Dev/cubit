import type { Project, WorkItemData } from '../../shared/projects.ts'
import type { PersistenceError } from './AtomicJsonFile.ts'
import type {
  PersistedAppState,
  PersistenceService,
  PersistenceUpdateOptions
} from './PersistenceService.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** The saved state for services, which report failures by throwing. */
export class SavedState {
  private readonly persistence: PersistenceService

  constructor(persistence: PersistenceService) {
    this.persistence = persistence
  }

  async state(): Promise<PersistedAppState> {
    const result = await this.persistence.load()
    if (!result.ok) throw persistenceFailure(result.error)
    return result.value
  }

  async item(id: string | null): Promise<WorkItemData> {
    if (!id) throw new UserFacingError('Work Item was not found.')
    let item: WorkItemData | undefined
    if (typeof this.persistence.loadItem === 'function') {
      const result = await this.persistence.loadItem(id)
      if (!result.ok) throw persistenceFailure(result.error)
      item = result.value
    } else {
      item = (await this.state()).workItems.find((candidate) => candidate.id === id)
    }
    if (!item) throw new UserFacingError('Work Item was not found.')
    return item
  }

  async project(id: string | null): Promise<Project> {
    if (!id) throw new UserFacingError('Project was not found.')
    let project: Project | undefined
    if (typeof this.persistence.loadProject === 'function') {
      const result = await this.persistence.loadProject(id)
      if (!result.ok) throw persistenceFailure(result.error)
      project = result.value
    } else {
      project = (await this.state()).projects.find((candidate) => candidate.id === id)
    }
    if (!project) throw new UserFacingError('Project was not found.')
    return project
  }

  /** Changes the saved state. `change` refuses by throwing a reason for the user. */
  async update(
    change: (state: PersistedAppState) => PersistedAppState,
    options?: PersistenceUpdateOptions
  ): Promise<void> {
    const saved = await this.persistence.update(
      (state) => ({ ok: true, value: change(state) }),
      options
    )
    if (!saved.ok) throw persistenceFailure(saved.error)
  }

  /** Replaces one Work Item, or does nothing if it was deleted in the meantime. */
  async updateItem(id: string, change: (item: WorkItemData) => WorkItemData): Promise<void> {
    await this.update((state) => {
      const index = state.workItems.findIndex((item) => item.id === id)
      if (index === -1) return state
      const current = state.workItems[index]
      const next = change(current)
      if (next === current) return state
      const workItems = state.workItems.slice()
      workItems[index] = next
      return { ...state, workItems }
    })
  }
}

/** The error to throw for data that could not be read or saved. */
export function persistenceFailure(error: PersistenceError): UserFacingError {
  return new UserFacingError(error.message, { cause: 'cause' in error ? error.cause : undefined })
}
