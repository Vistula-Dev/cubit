import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { getWorkItemLifecycle } from '../src/shared/workItemLifecycle.ts'

test('migrates and durably saves legacy Work Item timelines', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'ai-agile-persistence-'))
  const directory = join(userData, 'persistence')
  const path = join(directory, 'app-state.json')
  const savedAt = '2026-01-02T03:04:05.000Z'
  const projectId = crypto.randomUUID()
  const workItems = [
    {
      id: crypto.randomUUID(),
      projectId,
      name: 'Legacy draft',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft',
      ordering: 0
    },
    {
      id: crypto.randomUUID(),
      projectId,
      name: 'Legacy planning',
      description: '',
      assistanceMode: false,
      lifecycleState: 'planning',
      ordering: 0
    },
    {
      id: crypto.randomUUID(),
      projectId,
      name: 'Legacy assisted failure',
      description: '',
      assistanceMode: true,
      lifecycleState: 'failed',
      ordering: 0
    }
  ]

  try {
    await mkdir(directory)
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: { major: 1, minor: 0 },
        savedAt,
        projects: [],
        workItems
      })
    )

    const service = new PersistenceService(userData)
    const firstLoad = await service.load()
    assert.equal(firstLoad.ok, true)
    if (!firstLoad.ok) return
    assert.equal(firstLoad.value.workItems[0].timeline[0].type, 'work_item_created')
    assert.equal(firstLoad.value.workItems[0].timeline[0].timestamp, savedAt)
    assert.equal(getWorkItemLifecycle(firstLoad.value.workItems[1].timeline), 'planning')
    assert.equal(
      getWorkItemLifecycle(firstLoad.value.workItems[2].timeline),
      'execution_proposal_failed'
    )

    const migrated = JSON.parse(await readFile(path, 'utf8'))
    assert.deepEqual(migrated.schemaVersion, { major: 2, minor: 1 })
    assert.deepEqual(migrated.workItems[0].timeline, firstLoad.value.workItems[0].timeline)
    assert.equal('lifecycleState' in migrated.workItems[0], false)

    const secondLoad = await service.load()
    assert.equal(secondLoad.ok, true)
    if (secondLoad.ok)
      assert.deepEqual(
        secondLoad.value.workItems[0].timeline,
        firstLoad.value.workItems[0].timeline
      )
  } finally {
    await rm(userData, { recursive: true, force: true })
  }
})
