import { SkillCaptures } from './SkillCaptures.ts'
import { join, parse } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { ZodType } from 'zod'
import {
  conversationRecordSchema,
  type ConversationAttachment
} from '../../shared/conversations.ts'
import { ideaSchema } from '../../shared/ideas/ideas.ts'
import {
  projectSchema,
  workItemSchema,
  type Project,
  type WorkItemData
} from '../../shared/projects.ts'
import { createAppStateFile } from './appStateFile.ts'
import { type AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile.ts'
import {
  PERSISTENCE_SCHEMA_VERSION,
  type AppStateDocument,
  type PersistedAppState
} from './schemas.ts'
import { PersistenceWorkerClient } from './PersistenceWorkerClient.ts'
import { errorCode } from '../errorCode.ts'
import { reportUnexpectedError } from '../UserFacingError.ts'
import type { PerformanceTracker } from '../performance/PerformanceTracker.ts'

export type { PersistenceError, PersistenceResult } from './AtomicJsonFile.ts'
export type { PersistedAppState } from './schemas.ts'

export interface PersistenceUpdateOptions {
  /** Coalesces rapid non-critical writes asynchronously instead of waiting for disk sync. */
  coalesce?: boolean
}

export interface PersistenceServiceOptions {
  coalesceMs?: number
  /** How long to wait before a failed background save is tried again. */
  retryMs?: number
  performance?: PerformanceTracker
}

type SavedStateListener = (state: PersistedAppState, previous: PersistedAppState) => void
type FlushWaiter = (result: PersistenceResult<void>) => void

const DEFAULT_COALESCE_MS = 150
const DEFAULT_RETRY_MS = 5_000

/** A name that every platform accepts in a path, with its file type and at most 248 bytes. */
function pathSafeName(value: string): string {
  const { name, ext } = parse(value.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_'))
  const shortened = [...name].slice(0, 50).join('') + [...ext].slice(0, 12).join('')
  return shortened.replace(/[. ]+$/, '')
}

export class PersistenceService {
  readonly captures: SkillCaptures
  private readonly stateFile: AtomicJsonFile<AppStateDocument> | PersistenceWorkerClient
  private readonly userDataPath: string
  private readonly coalesceMs: number
  private readonly retryMs: number
  private readonly performance?: PerformanceTracker
  private readonly savedListeners = new Set<SavedStateListener>()
  private cache?: PersistedAppState
  private lastPersisted?: PersistedAppState
  private lastNotified?: PersistedAppState
  private initialLoad?: Promise<PersistenceResult<PersistedAppState>>
  private flushLoop?: Promise<void>
  private coalesceTimer?: ReturnType<typeof setTimeout>
  private dirty = false
  /** Set while a background save that was already reported as done has not reached the disk. */
  private backgroundSaveFailed = false
  private pendingWaiters: FlushWaiter[] = []
  private inFlightWaiters: FlushWaiter[] = []

  onSaved(listener: SavedStateListener): () => void {
    this.savedListeners.add(listener)
    return () => this.savedListeners.delete(listener)
  }

  constructor(userDataPath: string, workerPath?: string, options?: PersistenceServiceOptions) {
    this.userDataPath = userDataPath
    this.coalesceMs = options?.coalesceMs ?? DEFAULT_COALESCE_MS
    this.retryMs = options?.retryMs ?? DEFAULT_RETRY_MS
    this.performance = options?.performance
    this.captures = new SkillCaptures(userDataPath)
    this.stateFile =
      workerPath && existsSync(workerPath)
        ? new PersistenceWorkerClient(workerPath, userDataPath)
        : createAppStateFile(userDataPath)
  }

  get workspaceRoot(): string {
    return join(this.userDataPath, 'workspaces')
  }

  workspaceDirectory(workItemId: string, name: string): string {
    return join(this.workspaceRoot, workItemId, name)
  }

  async advisoryDirectory(ideaId: string): Promise<string> {
    const directory = join(this.userDataPath, 'advisory', ideaId)
    await mkdir(directory, { recursive: true })
    return directory
  }

  private attachmentDirectory(conversationId: string): string {
    return join(this.userDataPath, 'attachments', conversationId)
  }

  /** Saves each file under its number and its own name, so that agents see its type. */
  async saveAttachments(
    conversationId: string,
    turnId: string,
    attachments: ConversationAttachment[]
  ): Promise<void> {
    const directory = join(this.attachmentDirectory(conversationId), turnId)
    await mkdir(directory, { recursive: true })
    await Promise.all(
      attachments.map(({ name, data }, index) =>
        writeFile(join(directory, `${index}-${pathSafeName(name)}`), Buffer.from(data, 'base64'))
      )
    )
  }

  /** The saved files of a Turn by their number. A file that no longer exists leaves a gap. */
  async attachmentPaths(
    conversationId: string,
    turnId: string
  ): Promise<Array<string | undefined>> {
    const directory = join(this.attachmentDirectory(conversationId), turnId)
    const files = await readdir(directory).catch((error: unknown) => {
      if (errorCode(error) === 'ENOENT') return []
      throw error
    })
    const paths: Array<string | undefined> = []
    for (const file of files) paths[Number.parseInt(file)] = join(directory, file)
    return paths
  }

  async readAttachment(conversationId: string, turnId: string, index: number): Promise<string> {
    const path = (await this.attachmentPaths(conversationId, turnId))[index]
    if (!path) throw new Error('The saved attachment does not exist.')
    return (await readFile(path)).toString('base64')
  }

  async deleteAttachments(conversationId: string): Promise<void> {
    // Windows cannot delete a file while an agent reads it.
    await rm(this.attachmentDirectory(conversationId), {
      recursive: true,
      force: true,
      maxRetries: 5
    })
  }

  async deleteTurnAttachments(conversationId: string, turnId: string): Promise<void> {
    await rm(join(this.attachmentDirectory(conversationId), turnId), {
      recursive: true,
      force: true
    })
  }

  /** Synchronous read-only access to the cached state once loaded, for fatal crash capture. */
  cachedState(): PersistedAppState | undefined {
    return this.cache
  }

  /** Returns an isolated copy of the authoritative in-memory state, loading from disk once. */
  async load(): Promise<PersistenceResult<PersistedAppState>> {
    const loaded = await this.ensureLoaded()
    if (!loaded.ok) return loaded
    return { ok: true, value: structuredClone(loaded.value) }
  }

  /** Returns an isolated copy of one Work Item from the in-memory cache without cloning all state. */
  async loadItem(id: string): Promise<PersistenceResult<WorkItemData | undefined>> {
    const loaded = await this.ensureLoaded()
    if (!loaded.ok) return loaded
    const item = loaded.value.workItems.find((candidate) => candidate.id === id)
    return { ok: true, value: item ? structuredClone(item) : undefined }
  }

  async loadConversationTitle(id: string): Promise<PersistenceResult<string | undefined>> {
    const loaded = await this.ensureLoaded()
    if (!loaded.ok) return loaded
    const conversation = loaded.value.conversations.find((candidate) => candidate.id === id)
    return { ok: true, value: conversation?.title }
  }

  /** Returns an isolated copy of one Project from the in-memory cache without cloning all state. */
  async loadProject(id: string): Promise<PersistenceResult<Project | undefined>> {
    const loaded = await this.ensureLoaded()
    if (!loaded.ok) return loaded
    const project = loaded.value.projects.find((candidate) => candidate.id === id)
    return { ok: true, value: project ? structuredClone(project) : undefined }
  }

  async update(
    change: (state: PersistedAppState) => PersistenceResult<PersistedAppState>,
    options?: PersistenceUpdateOptions
  ): Promise<PersistenceResult<void>> {
    const loaded = await this.ensureLoaded()
    if (!loaded.ok) return loaded

    const current = this.cache!
    const next = change(current)
    if (!next.ok) return next
    if (isSameState(next.value, current)) return { ok: true, value: undefined }

    const validated = validateAndIsolateState(next.value, current)
    if (!validated.ok) return validated

    this.cache = validated.value
    this.dirty = true

    // After a failed background save the caller waits, so that it hears about a failure.
    if (options?.coalesce && !this.backgroundSaveFailed) {
      this.scheduleCoalescedFlush()
      return { ok: true, value: undefined }
    }
    return this.flushPending()
  }

  /** Writes all pending coalesced changes to disk and waits for any in-flight write to finish. */
  async flush(): Promise<PersistenceResult<void>> {
    this.clearCoalesceTimer()
    if (!this.dirty && !this.flushLoop) return { ok: true, value: undefined }
    return new Promise((resolve) => {
      if (this.dirty) {
        this.pendingWaiters.push(resolve)
        this.startFlushLoop()
      } else {
        this.inFlightWaiters.push(resolve)
      }
    })
  }

  private ensureLoaded(): Promise<PersistenceResult<PersistedAppState>> {
    if (this.cache) return Promise.resolve({ ok: true, value: this.cache })
    this.initialLoad ??= this.loadFromDisk().finally(() => {
      this.initialLoad = undefined
    })
    return this.initialLoad
  }

  private async loadFromDisk(): Promise<PersistenceResult<PersistedAppState>> {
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
      this.cache = state
      this.lastPersisted = state
      this.lastNotified = state
      return { ok: true, value: state }
    }
    return this.performance
      ? this.performance.measure('persistence', 'persistence.load', run)
      : run()
  }

  private flushPending(): Promise<PersistenceResult<void>> {
    this.clearCoalesceTimer()
    return new Promise((resolve) => {
      this.pendingWaiters.push(resolve)
      this.startFlushLoop()
    })
  }

  private scheduleCoalescedFlush(): void {
    if (this.flushLoop || this.coalesceTimer) return
    this.coalesceTimer = setTimeout(
      () => {
        this.coalesceTimer = undefined
        if (this.dirty) this.startFlushLoop()
      },
      this.backgroundSaveFailed ? this.retryMs : this.coalesceMs
    )
    this.coalesceTimer.unref()
  }

  private clearCoalesceTimer(): void {
    if (!this.coalesceTimer) return
    clearTimeout(this.coalesceTimer)
    this.coalesceTimer = undefined
  }

  private startFlushLoop(): void {
    if (this.flushLoop) return
    this.flushLoop = this.runFlushLoop().finally(() => {
      this.flushLoop = undefined
      if (this.dirty) {
        if (this.pendingWaiters.length > 0) this.startFlushLoop()
        else this.scheduleCoalescedFlush()
      }
    })
  }

  private async runFlushLoop(): Promise<void> {
    while (this.dirty) {
      const target = this.cache!
      const waiters = this.pendingWaiters
      this.pendingWaiters = []
      this.dirty = false

      this.performance?.increment('persistence.write')
      const write = (): Promise<PersistenceResult<void>> =>
        this.stateFile.write(
          { ...target, schemaVersion: PERSISTENCE_SCHEMA_VERSION },
          { skipValidation: true }
        )
      const result = this.performance
        ? await this.performance.measure('persistence', 'persistence.write', write)
        : await write()
      const finishedWaiters = [...waiters, ...this.inFlightWaiters]
      this.inFlightWaiters = []

      if (result.ok) {
        this.backgroundSaveFailed = false
        const previous = this.lastNotified ?? target
        this.lastPersisted = target
        this.lastNotified = target
        for (const listener of this.savedListeners)
          try {
            listener(target, previous)
          } catch (error) {
            // The state is saved, so its waiters must still hear about it.
            reportUnexpectedError(error)
          }
        for (const resolve of finishedWaiters) resolve(result)
        if (this.dirty && this.pendingWaiters.length === 0) break
      } else {
        if (waiters.length > 0) {
          // Changes made during the write build on the one that failed, so they fail with it.
          this.cache = this.lastPersisted
          this.dirty = false
          this.backgroundSaveFailed = false
          finishedWaiters.push(...this.pendingWaiters)
          this.pendingWaiters = []
        } else {
          this.dirty = true
          if (!this.backgroundSaveFailed)
            reportUnexpectedError(new Error(result.error.message, { cause: result.error }))
          this.backgroundSaveFailed = true
        }
        for (const resolve of finishedWaiters) resolve(result)
        if (!this.pendingWaiters.length) break
      }
    }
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

function isSameState(a: PersistedAppState, b: PersistedAppState): boolean {
  return (
    a === b ||
    (isSameArray(a.ideas, b.ideas) &&
      isSameArray(a.projects, b.projects) &&
      isSameArray(a.workItems, b.workItems) &&
      isSameArray(a.conversations, b.conversations))
  )
}

function isSameArray<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function validateAndIsolateState(
  next: PersistedAppState,
  previous: PersistedAppState
): PersistenceResult<PersistedAppState> {
  const ideas = validateAndIsolateSlice(next.ideas, previous.ideas, ideaSchema)
  if (!ideas.ok) return ideas
  const projects = validateAndIsolateSlice(next.projects, previous.projects, projectSchema)
  if (!projects.ok) return projects
  const workItems = validateAndIsolateSlice(next.workItems, previous.workItems, workItemSchema)
  if (!workItems.ok) return workItems
  const conversations = validateAndIsolateSlice(
    next.conversations,
    previous.conversations,
    conversationRecordSchema
  )
  if (!conversations.ok) return conversations
  return {
    ok: true,
    value: {
      ideas: ideas.value,
      projects: projects.value,
      workItems: workItems.value,
      conversations: conversations.value
    }
  }
}

function validateAndIsolateSlice<T>(
  next: unknown,
  previous: T[],
  schema: ZodType<T>
): PersistenceResult<T[]> {
  if (next === previous) return { ok: true, value: previous }
  if (!Array.isArray(next)) {
    return {
      ok: false,
      error: { code: 'invalid', message: 'Refusing to write an invalid document.' }
    }
  }
  const previousSet = new Set<unknown>(previous)
  const isolated: T[] = new Array(next.length)
  for (let i = 0; i < next.length; i++) {
    const item = next[i]
    if (previousSet.has(item)) {
      isolated[i] = item as T
      continue
    }
    const parsed = schema.safeParse(item)
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          code: 'invalid',
          message: 'Refusing to write an invalid document.',
          cause: parsed.error
        }
      }
    }
    isolated[i] = structuredClone(parsed.data)
  }
  return { ok: true, value: isolated }
}
