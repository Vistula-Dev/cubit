import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { resetPersistentState } from '../src/main/persistence/resetPersistentState.ts'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'

test('explicit reset recovers incompatible state and preserves worktrees', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-reset-'))
  try {
    await mkdir(join(directory, 'persistence'))
    await mkdir(join(directory, 'workspaces'))
    await mkdir(join(directory, 'integrations', 'github'), { recursive: true })
    await writeFile(
      join(directory, 'integrations', 'github', 'state.json'),
      'encrypted credentials'
    )
    await writeFile(join(directory, 'workspaces', 'keep'), 'local changes')
    await writeFile(join(directory, 'settings.json'), '{}')
    await writeFile(join(directory, 'providers.json'), '{}')
    await writeFile(join(directory, 'workspace-windows.json'), '{}')
    await writeFile(join(directory, 'persistence', 'app-state.json'), '{"schemaVersion":1}')
    const persistence = new PersistenceService(directory)
    const before = await persistence.load()
    assert.equal(before.ok, false)
    if (!before.ok)
      assert.equal(before.error.message, 'Persisted data uses an unsupported schema version.')
    await resetPersistentState(directory)
    assert.deepEqual(await persistence.load(), {
      ok: true,
      value: { projects: [], workItems: [], conversations: [] }
    })
    for (const name of ['settings.json', 'providers.json', 'workspace-windows.json'])
      await assert.rejects(readFile(join(directory, name)), { code: 'ENOENT' })
    assert.equal(await readFile(join(directory, 'workspaces', 'keep'), 'utf8'), 'local changes')
    await assert.rejects(readFile(join(directory, 'integrations', 'github', 'state.json')), {
      code: 'ENOENT'
    })
    await resetPersistentState(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
