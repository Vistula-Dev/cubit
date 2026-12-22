import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PersistenceService,
  type PersistedAppState
} from '../../src/main/persistence/PersistenceService.ts'

const directories: string[] = []

/** Empty saved state in its own directory, removed by `removeTemporaryPersistence`. */
export function temporaryPersistence(): PersistenceService {
  const directory = mkdtempSync(join(tmpdir(), 'cubit-test-state-'))
  directories.push(directory)
  return new PersistenceService(directory)
}

/** What a service has saved, or an error if it cannot be read. */
export async function savedState(persistence: PersistenceService): Promise<PersistedAppState> {
  const result = await persistence.load()
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

export async function removeTemporaryPersistence(): Promise<void> {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }))
  )
}
