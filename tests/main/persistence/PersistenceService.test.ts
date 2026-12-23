import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'

// Windows refuses to replace a file that is being read.
test('saves succeed while the state is read constantly', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-busy-state-'))
  const persistence = new PersistenceService(directory)
  let saving = true
  const readConstantly = async (): Promise<void> => {
    while (saving) assert.equal((await persistence.load()).ok, true)
  }
  try {
    const readers = Array.from({ length: 8 }, readConstantly)
    const saves: boolean[] = []
    for (let save = 0; save < 20; save++)
      saves.push((await persistence.update((state) => ({ ok: true, value: state }))).ok)
    saving = false
    await Promise.all(readers)
    assert.deepEqual(new Set(saves), new Set([true]))
  } finally {
    saving = false
    await rm(directory, { recursive: true, force: true, maxRetries: 5 })
  }
})
