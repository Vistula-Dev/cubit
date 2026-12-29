import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { resetPersistentState } from '../../../src/main/persistence/resetPersistentState.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'

test('explicit reset recovers incompatible state and preserves worktrees', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-reset-'))
  try {
    await mkdir(join(directory, 'persistence'))
    await mkdir(join(directory, 'diagnostics'))
    await mkdir(join(directory, 'drafts'))
    await writeFile(join(directory, 'drafts', 'draft.json'), '{"key":"workItem:new"}')
    await writeFile(
      join(directory, 'diagnostics', 'reports-index.json'),
      'private diagnostic history'
    )
    await mkdir(join(directory, 'workspaces'))
    await mkdir(join(directory, 'integrations', 'github'), { recursive: true })
    await writeFile(join(directory, 'integrations', 'github', 'links.json'), 'repository links')
    await writeFile(join(directory, 'workspaces', 'keep'), 'local changes')
    await writeFile(join(directory, 'settings.json'), '{}')
    await writeFile(join(directory, 'providers.json'), '{}')
    await writeFile(join(directory, 'workspace-windows.json'), '{}')
    await writeFile(
      join(directory, 'persistence', 'app-state.json'),
      '{"schemaVersion":{"major":1,"minor":0}}'
    )
    const persistence = new PersistenceService(directory)
    const before = await persistence.load()
    assert.equal(before.ok, false)
    if (!before.ok)
      assert.equal(before.error.message, 'Persisted data uses an unsupported schema version.')
    await resetPersistentState(directory)
    await assert.rejects(readFile(join(directory, 'diagnostics', 'reports-index.json')), {
      code: 'ENOENT'
    })
    await assert.rejects(readFile(join(directory, 'drafts', 'draft.json')), {
      code: 'ENOENT'
    })
    assert.deepEqual(await persistence.load(), {
      ok: true,
      value: { ideas: [], projects: [], workItems: [], conversations: [] }
    })
    for (const name of ['settings.json', 'providers.json', 'workspace-windows.json'])
      await assert.rejects(readFile(join(directory, name)), { code: 'ENOENT' })
    assert.equal(await readFile(join(directory, 'workspaces', 'keep'), 'utf8'), 'local changes')
    await assert.rejects(readFile(join(directory, 'integrations', 'github', 'links.json')), {
      code: 'ENOENT'
    })
    await resetPersistentState(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
