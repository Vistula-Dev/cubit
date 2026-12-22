import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { PersistenceService } from '../../src/main/persistence/PersistenceService.ts'
import { newRun, WorkItemRuns } from '../../src/main/workItems/WorkItemRuns.ts'
import { SavedState } from '../../src/main/persistence/SavedState.ts'

test('a Run that cannot start gives up its slot even when the failure cannot be saved', async () => {
  const released: string[] = []
  const persistence = {
    update: async () => ({ ok: false, error: { code: 'write_failed', message: 'Disk is full.' } })
  } as unknown as PersistenceService
  const runs = new WorkItemRuns(new SavedState(persistence), {
    claim: () => {},
    release: (runId) => released.push(runId),
    changed: async () => {}
  })
  const run = newRun(randomUUID(), { providerId: 'codex', modelId: 'model', effort: null })
  await runs.abandon(randomUUID(), run.id, 'The agent could not start.')
  assert.deepEqual(released, [run.id])
})
