import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'

// On Windows, replacing the state file fails while a read holds it open; reads must not race saves.
test('saves succeed while the same service is read continuously', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-persistence-'))
  try {
    const persistence = new PersistenceService(directory)
    let saving = true
    const readers = Array.from({ length: 4 }, async () => {
      while (saving) assert.ok((await persistence.load()).ok)
    })
    const saves = []
    for (let index = 0; index < 40; index++)
      saves.push(
        persistence.update((state) => ({
          ok: true,
          value: { ...state, ideas: [...state.ideas] }
        }))
      )
    const results = await Promise.all(saves)
    saving = false
    await Promise.all(readers)
    assert.deepEqual(
      results.filter((result) => !result.ok),
      []
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
