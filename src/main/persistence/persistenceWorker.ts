import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { AtomicJsonFile } from './AtomicJsonFile.ts'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  type AppStateDocument
} from './schemas.ts'

const file = new AtomicJsonFile(
  join((workerData as { directory: string }).directory, 'persistence'),
  'app-state.json',
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION
)

parentPort?.on(
  'message',
  async ({
    id,
    action,
    document
  }: {
    id: number
    action: 'read' | 'write'
    document: AppStateDocument
  }) => {
    const result = action === 'read' ? await file.read(document) : await file.write(document)
    parentPort?.postMessage({ id, result })
  }
)
