import { SkillCaptures } from './SkillCaptures.ts'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { ConversationAttachment } from '../../shared/conversations.ts'
import { createAppStateFile } from './appStateFile.ts'
import { type AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile.ts'
import {
  PERSISTENCE_SCHEMA_VERSION,
  type AppStateDocument,
  type PersistedAppState
} from './schemas.ts'
import { PersistenceWorkerClient } from './PersistenceWorkerClient.ts'
import type { PerformanceTracker } from '../performance/PerformanceTracker.ts'

export type { PersistenceError, PersistenceResult } from './AtomicJsonFile.ts'
export type { PersistedAppState } from './schemas.ts'

type SavedStateListener = (state: PersistedAppState, previous: PersistedAppState) => void

export class PersistenceService {
  readonly captures: SkillCaptures
  private readonly stateFile: AtomicJsonFile<AppStateDocument> | PersistenceWorkerClient
  private readonly userDataPath: string
  private readonly performance?: PerformanceTracker
  private queue: Promise<void> = Promise.resolve()
  private readonly savedListeners = new Set<SavedStateListener>()

  onSaved(listener: SavedStateListener): () => void {
    this.savedListeners.add(listener)
    return () => this.savedListeners.delete(listener)
  }

  constructor(userDataPath: string, workerPath?: string, performance?: PerformanceTracker) {
    this.userDataPath = userDataPath
    this.performance = performance
    this.captures = new SkillCaptures(userDataPath)
    this.stateFile =
      workerPath && existsSync(workerPath)
        ? new PersistenceWorkerClient(workerPath, userDataPath)
        : createAppStateFile(userDataPath)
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

  /** Waits for pending saves, because Windows cannot replace a file that is being read. */
  async load(): Promise<PersistenceResult<PersistedAppState>> {
    return this.enqueue(() => this.loadNow())
  }

  private async loadNow(): Promise<PersistenceResult<PersistedAppState>> {
    this.performance?.increment('persistence.read')
    const run = async (): Promise<PersistenceResult<PersistedAppState>> => {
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
    return this.performance
      ? this.performance.measure('persistence', 'persistence.load', run)
      : run()
  }

  async update(
    change: (state: PersistedAppState) => PersistenceResult<PersistedAppState>
  ): Promise<PersistenceResult<void>> {
    return this.enqueue(async () => {
      const current = await this.loadNow()
      if (!current.ok) return current
      const next = change(current.value)
      return next.ok ? this.saveNow(next.value, current.value) : next
    })
  }

  private async enqueue<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = this.queue.then(operation)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  private async saveNow(
    state: PersistedAppState,
    previous: PersistedAppState
  ): Promise<PersistenceResult<void>> {
    this.performance?.increment('persistence.write')
    const run = (): Promise<PersistenceResult<void>> =>
      this.stateFile.write({
        ...state,
        schemaVersion: PERSISTENCE_SCHEMA_VERSION
      })
    const result = this.performance
      ? await this.performance.measure('persistence', 'persistence.write', run)
      : await run()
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
