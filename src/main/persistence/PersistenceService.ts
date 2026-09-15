import { join } from 'node:path'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../shared/workItemTimeline.ts'
import { AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile.ts'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  persistedAppStateSchema,
  rendererAppStateSchema,
  type AppStateDocument,
  type PersistedAppState
} from './schemas.ts'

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
    if (!result.ok) return result

    const timestamp = result.value.savedAt ?? new Date().toISOString()
    const requiresMigration = result.value.workItems.some(
      ({ lifecycleState, timeline }) => lifecycleState !== undefined || !timeline
    )
    const state: PersistedAppState = {
      projects: result.value.projects,
      workItems: result.value.workItems.map(({ lifecycleState, timeline, ...workItem }) => {
        // ponytail: legacy data has no event times; its last save is the closest durable value.
        const migratedTimeline: WorkItemTimelineEntry[] = timeline
          ? [...timeline]
          : [
              createWorkItemTimelineEntry(
                { type: 'work_item_created', description: 'Work Item created.' },
                timestamp
              )
            ]
        const lifecycleEntry = legacyLifecycleEntry(
          workItem.assistanceMode,
          lifecycleState,
          timestamp
        )
        if (lifecycleEntry) migratedTimeline.push(lifecycleEntry)
        return { ...workItem, timeline: migratedTimeline }
      })
    }
    if (requiresMigration) {
      const migration = await this.saveNow(state)
      if (!migration.ok) return migration
    }
    return { ok: true, value: state }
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

type LegacyLifecycle = NonNullable<AppStateDocument['workItems'][number]['lifecycleState']>

function legacyLifecycleEntry(
  assistanceMode: boolean,
  lifecycleState: LegacyLifecycle | undefined,
  timestamp: string
): WorkItemTimelineEntry | undefined {
  let input: WorkItemTimelineEntryInput | undefined
  if (assistanceMode && lifecycleState === 'failed') {
    input = {
      type: 'execution_proposal_failed',
      description: 'Execution proposal failed.',
      payload: { message: 'The legacy Work Item was in a failed state.' }
    }
  } else if (assistanceMode && lifecycleState && lifecycleState !== 'draft') {
    input = {
      type: 'execution_proposal_requested',
      description: 'Execution proposal requested.'
    }
  } else if (!assistanceMode) {
    const entries: Partial<Record<LegacyLifecycle, WorkItemTimelineEntryInput>> = {
      planning: { type: 'moved_to_planning', description: 'Moved to Planning.' },
      implementing: { type: 'moved_to_implementing', description: 'Moved to Implementing.' },
      awaiting_publication_approval: { type: 'moved_to_review', description: 'Moved to Review.' },
      completed: { type: 'moved_to_complete', description: 'Moved to Complete.' }
    }
    input = lifecycleState ? entries[lifecycleState] : undefined
  }
  return input ? createWorkItemTimelineEntry(input, timestamp) : undefined
}
