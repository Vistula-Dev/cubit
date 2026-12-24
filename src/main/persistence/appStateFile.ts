import { join } from 'node:path'
import { AtomicJsonFile, type PersistenceResult } from './AtomicJsonFile.ts'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION,
  type AppStateDocument
} from './schemas.ts'

export type PersistenceWorkerAction = 'read' | 'write'
export type PersistenceWorkerResult = PersistenceResult<AppStateDocument> | PersistenceResult<void>

export interface PersistenceWorkerRequest {
  id: number
  action: PersistenceWorkerAction
  document: AppStateDocument
  skipValidation?: boolean
}

export interface PersistenceWorkerResponse {
  id: number
  result: PersistenceWorkerResult
}

export function createAppStateFile(userDataPath: string): AtomicJsonFile<AppStateDocument> {
  return new AtomicJsonFile(
    join(userDataPath, 'persistence'),
    'app-state.json',
    appStateDocumentSchema,
    PERSISTENCE_SCHEMA_VERSION
  )
}
