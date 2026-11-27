import { join } from 'node:path'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { ConversationAttachment } from '../../shared/conversations.ts'
import { AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile.ts'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  persistedAppStateSchema,
  type AppStateDocument,
  type PersistedAppState
} from './schemas.ts'

export type { PersistenceError, PersistenceResult } from './AtomicJsonFile'
export type { PersistedAppState } from './schemas'

type SavedStateListener = (state: PersistedAppState, previous: PersistedAppState) => void

export class PersistenceService {
  private readonly stateFile: AtomicJsonFile<AppStateDocument>
  private readonly userDataPath: string
  private saveQueue: Promise<void> = Promise.resolve()
  private readonly savedListeners = new Set<SavedStateListener>()

  onSaved(listener: SavedStateListener): () => void {
    this.savedListeners.add(listener)
    return () => this.savedListeners.delete(listener)
  }

  constructor(userDataPath: string) {
    this.userDataPath = userDataPath
    this.stateFile = new AtomicJsonFile(
      join(userDataPath, 'persistence'),
      'app-state.json',
      appStateDocumentSchema,
      PERSISTENCE_SCHEMA_VERSION
    )
  }

  workspaceDirectory(workItemId: string, name: string): string {
    return join(this.userDataPath, 'workspaces', workItemId, name)
  }

  async advisoryDirectory(ideaId: string): Promise<string> {
    const directory = join(this.userDataPath, 'advisory', ideaId)
    await mkdir(directory, { recursive: true })
    return directory
  }

  private attachmentDirectory(conversationId: string): string {
    return join(this.userDataPath, 'attachments', conversationId)
  }

  async saveAttachments(
    conversationId: string,
    turnId: string,
    attachments: ConversationAttachment[]
  ): Promise<void> {
    const directory = join(this.attachmentDirectory(conversationId), turnId)
    await mkdir(directory, { recursive: true })
    await Promise.all(
      attachments.map((attachment, index) =>
        writeFile(join(directory, String(index)), Buffer.from(attachment.data, 'base64'))
      )
    )
  }

  async readAttachment(conversationId: string, turnId: string, index: number): Promise<string> {
    return (
      await readFile(join(this.attachmentDirectory(conversationId), turnId, String(index)))
    ).toString('base64')
  }

  async deleteAttachments(conversationId: string): Promise<void> {
    await rm(this.attachmentDirectory(conversationId), { recursive: true, force: true })
  }

  // Reads share the save queue: on Windows, replacing the file fails while it is open for reading.
  load(): Promise<PersistenceResult<PersistedAppState>> {
    return this.enqueue(() => this.read())
  }

  private async read(): Promise<PersistenceResult<PersistedAppState>> {
    const result = await this.stateFile.read(this.emptyDocument())
    if (!result.ok) return result

    const state: PersistedAppState = {
      ideas: result.value.ideas,
      projects: result.value.projects,
      conversations: result.value.conversations,
      workItems: result.value.workItems
    }
    return { ok: true, value: state }
  }

  async update(
    change: (state: PersistedAppState) => PersistenceResult<PersistedAppState>
  ): Promise<PersistenceResult<void>> {
    return this.enqueue(async () => {
      const current = await this.read()
      if (!current.ok) return current
      const next = change(current.value)
      return next.ok ? this.saveNow(next.value, current.value) : next
    })
  }

  private async enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const save = this.saveQueue.then(operation)
    this.saveQueue = save.then(
      () => undefined,
      () => undefined
    )
    return save
  }

  private async saveNow(
    state: PersistedAppState,
    previous: PersistedAppState
  ): Promise<PersistenceResult<void>> {
    if (!persistedAppStateSchema.safeParse(state).success) {
      return {
        ok: false,
        error: { code: 'invalid', message: 'Refusing to save invalid application state.' }
      }
    }
    const result = await this.stateFile.write({
      ...state,
      schemaVersion: PERSISTENCE_SCHEMA_VERSION
    })
    if (result.ok) for (const listener of this.savedListeners) listener(state, previous)
    return result
  }

  private emptyDocument(): AppStateDocument {
    return {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [],
      workItems: [],
      conversations: []
    }
  }
}
