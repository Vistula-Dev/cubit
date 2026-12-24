import { parentPort, workerData } from 'node:worker_threads'
import {
  createAppStateFile,
  type PersistenceWorkerAction,
  type PersistenceWorkerRequest,
  type PersistenceWorkerResponse,
  type PersistenceWorkerResult
} from './appStateFile.ts'

const file = createAppStateFile((workerData as { directory: string }).directory)

function workerFailure(action: PersistenceWorkerAction, message: string): PersistenceWorkerResult {
  return {
    ok: false,
    error: { code: action === 'read' ? 'read_failed' : 'write_failed', message }
  }
}

function sanitizeResult(result: PersistenceWorkerResult): PersistenceWorkerResult {
  if (result.ok) return result
  const { code, message } = result.error
  return { ok: false, error: { code, message } }
}

parentPort?.on(
  'message',
  async ({ id, action, document, skipValidation }: PersistenceWorkerRequest) => {
    let result: PersistenceWorkerResult
    try {
      result =
        action === 'read'
          ? await file.read(document)
          : await file.write(document, { skipValidation })
    } catch (error) {
      result = workerFailure(
        action,
        error instanceof Error ? error.message : 'Persistence worker operation failed.'
      )
    }
    const response: PersistenceWorkerResponse = { id, result: sanitizeResult(result) }
    parentPort?.postMessage(response)
  }
)
