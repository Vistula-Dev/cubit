import { Worker } from 'node:worker_threads'
import type { AppStateDocument } from './schemas.ts'
import type { PersistenceResult } from './AtomicJsonFile.ts'

type WorkerResult = PersistenceResult<AppStateDocument> | PersistenceResult<void>

export class PersistenceWorkerClient {
  private readonly worker: Worker
  private readonly pending = new Map<number, (result: WorkerResult) => void>()
  private sequence = 0
  private failed = false

  constructor(path: string, directory: string) {
    this.worker = new Worker(path, { workerData: { directory } })
    this.worker.unref()
    this.worker.on('message', (message: { id: number; result: WorkerResult }) => {
      const resolve = this.pending.get(message.id)
      if (!resolve) return
      this.pending.delete(message.id)
      if (!this.pending.size) this.worker.unref()
      resolve(message.result)
    })
    const fail = (): void => {
      this.failed = true
      for (const resolve of this.pending.values())
        resolve({
          ok: false,
          error: { code: 'write_failed', message: 'Persistence worker stopped.' }
        })
      this.pending.clear()
      this.worker.unref()
    }
    this.worker.on('error', fail)
    this.worker.on('exit', fail)
  }

  read(defaultValue: AppStateDocument): Promise<PersistenceResult<AppStateDocument>> {
    return this.request('read', defaultValue) as Promise<PersistenceResult<AppStateDocument>>
  }

  write(document: AppStateDocument): Promise<PersistenceResult<void>> {
    return this.request('write', document) as Promise<PersistenceResult<void>>
  }

  private request(action: 'read' | 'write', document: AppStateDocument): Promise<WorkerResult> {
    if (this.failed)
      return Promise.resolve({
        ok: false,
        error: { code: 'write_failed', message: 'Persistence worker stopped.' }
      })
    return new Promise((resolve) => {
      const id = ++this.sequence
      this.pending.set(id, resolve)
      this.worker.ref()
      try {
        this.worker.postMessage({ id, action, document })
      } catch {
        this.pending.delete(id)
        if (!this.pending.size) this.worker.unref()
        resolve({
          ok: false,
          error: { code: 'write_failed', message: 'Persistence worker failed.' }
        })
      }
    })
  }
}
