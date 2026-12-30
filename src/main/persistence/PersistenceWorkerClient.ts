import { Worker } from 'node:worker_threads'
import type { AtomicJsonFile, AtomicWriteOptions, PersistenceResult } from './AtomicJsonFile.ts'
import {
  createAppStateFile,
  type PersistenceWorkerAction,
  type PersistenceWorkerRequest,
  type PersistenceWorkerResponse,
  type PersistenceWorkerResult
} from './appStateFile.ts'
import type { AppStateDocument } from './schemas.ts'

interface PendingWorkerRequest {
  action: PersistenceWorkerAction
  resolve: (result: PersistenceWorkerResult) => void
}

function workerFailure(action: PersistenceWorkerAction, message: string): PersistenceWorkerResult {
  return {
    ok: false,
    error: { code: action === 'read' ? 'read_failed' : 'write_failed', message }
  }
}

export class PersistenceWorkerClient {
  private readonly worker: Worker
  private readonly directory: string
  private readonly pending = new Map<number, PendingWorkerRequest>()
  private fallback?: AtomicJsonFile<AppStateDocument>
  private sequence = 0
  private failed = false

  constructor(path: string, directory: string) {
    this.directory = directory
    this.worker = new Worker(path, { workerData: { directory } })
    this.worker.unref()
    this.worker.on('message', (message: PersistenceWorkerResponse) => {
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      if (!this.pending.size) this.worker.unref()
      entry.resolve(message.result)
    })
    const fail = (): void => {
      this.failed = true
      for (const entry of this.pending.values())
        entry.resolve(workerFailure(entry.action, 'Persistence worker stopped.'))
      this.pending.clear()
      this.worker.unref()
    }
    this.worker.on('error', fail)
    this.worker.on('exit', fail)
  }

  read(defaultValue: AppStateDocument): Promise<PersistenceResult<AppStateDocument>> {
    if (this.failed) return this.fallbackFile().read(defaultValue)
    return this.request('read', defaultValue) as Promise<PersistenceResult<AppStateDocument>>
  }

  write(
    document: AppStateDocument,
    options?: AtomicWriteOptions
  ): Promise<PersistenceResult<void>> {
    if (this.failed) return this.fallbackFile().write(document, options)
    return this.request('write', document, options?.skipValidation) as Promise<
      PersistenceResult<void>
    >
  }

  private fallbackFile(): AtomicJsonFile<AppStateDocument> {
    this.fallback ??= createAppStateFile(this.directory)
    return this.fallback
  }

  private request(
    action: PersistenceWorkerAction,
    document: AppStateDocument,
    skipValidation?: boolean
  ): Promise<PersistenceWorkerResult> {
    return new Promise((resolve) => {
      const id = ++this.sequence
      this.pending.set(id, { action, resolve })
      this.worker.ref()
      try {
        const message: PersistenceWorkerRequest = { id, action, document, skipValidation }
        this.worker.postMessage(message)
      } catch {
        this.pending.delete(id)
        if (!this.pending.size) this.worker.unref()
        resolve(workerFailure(action, 'Persistence worker failed.'))
      }
    })
  }
}
