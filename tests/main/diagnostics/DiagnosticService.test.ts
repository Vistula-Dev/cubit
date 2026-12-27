import { snapshotPublisher } from '../../../src/main/snapshotPublisher.ts'
import { diagnosticReplySchema, type DiagnosticReply } from '../../../src/shared/diagnostics.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import syncFs from 'node:fs'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DiagnosticService } from '../../../src/main/diagnostics/DiagnosticService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { workItemSchema } from '../../../src/shared/projects.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'

const versions = { version: 'test', electron: 'test', platform: 'test' }
interface Fixture {
  path: string
  persistence: PersistenceService
  service: DiagnosticService
  create: () => DiagnosticService
  cleanup: () => Promise<void>
}
async function fixture(): Promise<Fixture> {
  const path = await mkdtemp(join(tmpdir(), 'cubit-diagnostic-'))
  const persistence = new PersistenceService(path)
  const create = (): DiagnosticService =>
    new DiagnosticService(path, persistence, async () => path, versions)
  const service = create()
  await service.initialize()
  return {
    path,
    persistence,
    service,
    create,
    cleanup: () => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
}

test('captures and deletions publish changed diagnostic summaries only', async (t) => {
  const { service, cleanup } = await fixture()
  t.after(cleanup)
  const events: DiagnosticReply[] = []
  service.onChanged = snapshotPublisher(
    () => service.snapshot(),
    diagnosticReplySchema,
    (reply) => events.push(reply)
  )
  await service.capture('app-error', 'test')
  service.onChanged()
  await service.remove(events[0].reports[0].id)
  assert.deepEqual(
    events.map((event) => event.reports.length),
    [1, 0]
  )
})

test('retains 10 local groups and groups identical errors without saving secrets', async () => {
  const f = await fixture()
  try {
    await f.service.capture(
      'app-error',
      'password="private-value" alice@example.com C:\\Users\\Alice\\repo'
    )
    await f.service.capture(
      'app-error',
      'password="private-value" alice@example.com C:\\Users\\Alice\\repo'
    )
    assert.equal(f.service.snapshot().reports[0].occurrences, 2)
    const firstId = f.service.snapshot().reports[0].id
    const indexText = await readFile(join(f.path, 'diagnostics', 'reports-index.json'), 'utf8')
    const reportText = await readFile(
      join(f.path, 'diagnostics', 'reports', `${firstId}.json`),
      'utf8'
    )
    for (const secret of ['private-value', 'alice@example.com', 'Alice']) {
      assert.ok(!indexText.includes(secret))
      assert.ok(!reportText.includes(secret))
    }
    assert.ok(!indexText.includes('"evidence"'))
    assert.equal((await f.service.report(firstId)).occurrences, 2)
    for (let i = 0; i < 12; i++) await f.service.capture('app-error', `failure ${i}`)
    assert.equal(f.service.snapshot().reports.length, 10)
    assert.equal((await readdir(join(f.path, 'diagnostics', 'reports'))).length, 10)
    assert.ok(!f.service.snapshot().reports.some(({ error }) => error.includes('password')))
    assert.equal(f.service.snapshot().noticeCount, 0)
    await f.service.closeClean()
    const next = f.create()
    await next.initialize()
    assert.equal(next.snapshot().noticeCount, 10)
    await next.acknowledge()
    assert.equal(next.snapshot().noticeCount, 0)
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('unexpected shutdown captures last viewed evidence and clean quit does not report', async () => {
  const f = await fixture()
  try {
    const item = workItemSchema.parse({
      id: randomUUID(),
      projectId: randomUUID(),
      name: 'pre-recovery evidence',
      description: 'history',
      assistanceMode: true,
      ordering: 0,
      timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' })]
    })
    assert.ok(
      (
        await f.persistence.update((state) => ({
          ok: true,
          value: { ...state, workItems: [item] }
        }))
      ).ok
    )
    f.service.setContext(item.id)
    await f.service.settle()
    const next = f.create()
    await next.initialize()
    const report = await next.report(next.snapshot().reports[0].id)
    assert.equal(report.trigger, 'unexpected-shutdown')
    assert.ok(JSON.stringify(report.evidence).includes('pre-recovery evidence'))
    assert.equal(next.snapshot().noticeCount, 1)
    await next.closeClean()
    const clean = f.create()
    await clean.initialize()
    assert.equal(clean.snapshot().reports.length, 1)
    await clean.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('failed Runs capture once across saves while cancellations and old failures do not', async () => {
  const f = await fixture()
  try {
    const item = workItemSchema.parse({
      id: randomUUID(),
      projectId: randomUUID(),
      name: 'run',
      description: '',
      assistanceMode: true,
      ordering: 0,
      timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' })]
    })
    const run = {
      id: randomUUID(),
      profile: {
        target: { providerId: 'codex', modelId: 'test', effort: null },
        accessScope: 'workspace-write',
        interactionMode: 'autonomous'
      },
      status: 'failed',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      turnId: null
    }
    item.implementationRuns = [run] as typeof item.implementationRuns
    assert.ok(
      (
        await f.persistence.update((state) => ({
          ok: true,
          value: { ...state, workItems: [item] }
        }))
      ).ok
    )
    await f.service.watch()
    await f.persistence.update((state) => ({ ok: true, value: state }))
    await f.service.settle()
    assert.equal(f.service.snapshot().reports.length, 0)
    item.implementationRuns.push({
      ...run,
      id: randomUUID()
    } as (typeof item.implementationRuns)[number])
    await f.persistence.update((state) => ({ ok: true, value: { ...state, workItems: [item] } }))
    await f.persistence.update((state) => ({ ok: true, value: state }))
    await f.service.settle()
    assert.equal(f.service.snapshot().reports.length, 1)
    assert.equal(f.service.snapshot().reports[0].occurrences, 1)
    item.implementationRuns.push({
      ...run,
      id: randomUUID(),
      status: 'cancelled'
    } as (typeof item.implementationRuns)[number])
    await f.persistence.update((state) => ({ ok: true, value: { ...state, workItems: [item] } }))
    await f.service.settle()
    assert.equal(f.service.snapshot().reports.length, 1)
    await f.service.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('fatal error reports survive restart without a duplicate unexpected-shutdown report', async () => {
  const f = await fixture()
  try {
    f.service.captureFatal(new Error('password="never-share-this"'))
    const next = f.create()
    await next.initialize()
    assert.equal(next.snapshot().reports.length, 1)
    assert.equal(next.snapshot().reports[0].trigger, 'app-error')
    assert.ok(
      !JSON.stringify(await next.report(next.snapshot().reports[0].id)).includes('never-share-this')
    )
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('startup deletes report files that the index does not list and keeps the others', async () => {
  const f = await fixture()
  try {
    await f.service.capture('app-error', 'listed')
    const { id } = f.service.snapshot().reports[0]
    await f.service.closeClean()
    const reports = join(f.path, 'diagnostics', 'reports')
    await writeFile(join(reports, `${randomUUID()}.json`), '{}')
    const next = f.create()
    await next.initialize()
    assert.deepEqual(await readdir(reports), [`${id}.json`])
    assert.equal((await next.report(id)).error, 'listed')
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('corrupt diagnostic storage stays visible without overwriting it or recursing', async () => {
  const f = await fixture()
  try {
    await f.service.closeClean()
    await writeFile(join(f.path, 'diagnostics', 'reports-index.json'), 'corrupt')
    const next = f.create()
    await next.initialize()
    await next.capture('app-error', 'unexpected')
    const { ok, reports } = next.snapshot()
    assert.equal(ok, false)
    assert.equal(reports.length, 1)
    assert.equal((await next.report(reports[0].id)).error, 'unexpected')
    await next.remove(reports[0].id)
    await assert.rejects(next.report(reports[0].id), /not found/)
    assert.equal(
      await readFile(join(f.path, 'diagnostics', 'reports-index.json'), 'utf8'),
      'corrupt'
    )
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('a responsive renderer after a crash leaves later unexpected shutdown detectable', async () => {
  const f = await fixture()
  try {
    await f.service.capture('renderer-crash', 'Renderer crashed')
    f.service.rendererResponsive()
    await f.service.settle()
    const next = f.create()
    await next.initialize()
    assert.deepEqual(
      next
        .snapshot()
        .reports.map((report) => report.trigger)
        .sort(),
      ['renderer-crash', 'unexpected-shutdown']
    )
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('a failed crash report write does not suppress next-launch recovery', async () => {
  const f = await fixture()
  try {
    await mkdir(join(f.path, 'diagnostics', 'reports-index.json'))
    await f.service.capture('renderer-crash', 'Renderer crashed')
    assert.equal(f.service.snapshot().ok, false)
    const marker = JSON.parse(await readFile(join(f.path, 'diagnostics', 'session.json'), 'utf8'))
    assert.equal(marker.crashCaptured, false)
    await f.service.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('fatal evidence survives a late regular-store snapshot replacing the shared report index', async () => {
  const f = await fixture()
  try {
    await f.service.capture('app-error', 'Earlier nonfatal report')
    const indexPath = join(f.path, 'diagnostics', 'reports-index.json')
    const earlierSnapshot = await readFile(indexPath, 'utf8')
    f.service.captureFatal(new Error('Fatal evidence must survive'))
    // A previously started asynchronous write can finish after the fatal observer.
    await writeFile(indexPath, earlierSnapshot)
    const next = f.create()
    await next.initialize()
    assert.ok(
      next.snapshot().reports.some((report) => report.error.includes('Fatal evidence must survive'))
    )
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('queued automatic capture keeps the Work Item context from the time of failure', async () => {
  const f = await fixture()
  try {
    const makeItem = (name: string): ReturnType<typeof workItemSchema.parse> =>
      workItemSchema.parse({
        id: randomUUID(),
        projectId: randomUUID(),
        name,
        description: '',
        assistanceMode: true,
        ordering: 0,
        timeline: [
          createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' })
        ]
      })
    const first = makeItem('Viewed at failure'),
      second = makeItem('Viewed later')
    await f.persistence.update((state) => ({
      ok: true,
      value: { ...state, workItems: [first, second] }
    }))
    await f.service.watch()
    f.service.setContext(first.id)
    const capture = f.service.capture('app-error', 'Failure before navigation')
    f.service.setContext(second.id)
    await capture
    const report = await f.service.report(f.service.snapshot().reports[0].id)
    assert.deepEqual(report.workItemIds, [first.id])
    assert.ok(!JSON.stringify(report.evidence).includes('Viewed later'))
    await f.service.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('selecting Work Items triggers zero synchronous disk writes and lazy report files stay out of memory', async (context) => {
  const f = await fixture()
  try {
    const writeSyncSpy = context.mock.method(syncFs, 'writeFileSync')
    const renameSyncSpy = context.mock.method(syncFs, 'renameSync')
    syncBuiltinESMExports()

    const firstId = randomUUID()
    const secondId = randomUUID()
    f.service.setContext(firstId)
    f.service.setContext(secondId)
    assert.equal(writeSyncSpy.mock.callCount(), 0)
    assert.equal(renameSyncSpy.mock.callCount(), 0)

    await f.service.settle()
    assert.equal(writeSyncSpy.mock.callCount(), 0)
    assert.equal(renameSyncSpy.mock.callCount(), 0)
    const marker = JSON.parse(await readFile(join(f.path, 'diagnostics', 'session.json'), 'utf8'))
    assert.equal(marker.lastWorkItemId, secondId)

    await f.service.capture('app-error', 'Stored lazily on disk')
    const id = f.service.snapshot().reports[0].id
    // In-memory index entries must not retain full evidence blobs.
    const inMemoryReports = (f.service as unknown as { reports: Record<string, unknown>[] }).reports
    assert.equal('evidence' in inMemoryReports[0], false)

    const loaded = await f.service.report(id)
    assert.equal(loaded.id, id)
    assert.ok('evidence' in loaded)

    await f.service.remove(id)
    await assert.rejects(readFile(join(f.path, 'diagnostics', 'reports', `${id}.json`)), {
      code: 'ENOENT'
    })
    await f.service.closeClean()
  } finally {
    context.mock.restoreAll()
    syncBuiltinESMExports()
    await f.cleanup()
  }
})

test('deferred unexpected-shutdown collection skips evidence collection during initialize until triggered', async () => {
  const f = await fixture()
  try {
    const item = workItemSchema.parse({
      id: randomUUID(),
      projectId: randomUUID(),
      name: 'Deferred evidence',
      description: '',
      assistanceMode: true,
      ordering: 0,
      workspace: {
        branch: 'cubit/deferred-evidence',
        baseCommit: '0'.repeat(40),
        sourceBranch: 'dev'
      },
      timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: 'Created' })]
    })
    await f.persistence.update((state) => ({
      ok: true,
      value: { ...state, workItems: [item] }
    }))
    f.service.setContext(item.id)
    await f.service.settle()

    let directoryLookups = 0
    const next = new DiagnosticService(
      f.path,
      f.persistence,
      async () => {
        directoryLookups++
        throw new Error('Workspace unavailable in test')
      },
      versions
    )
    await next.initialize({ deferUnexpectedShutdown: true })
    assert.equal(directoryLookups, 0)
    assert.equal(next.snapshot().reports.length, 0)

    await next.collectUnexpectedShutdown()
    assert.equal(directoryLookups, 1)
    assert.equal(next.snapshot().reports.length, 1)
    assert.equal(next.snapshot().reports[0].trigger, 'unexpected-shutdown')
    assert.equal(next.snapshot().noticeCount, 1)
    const report = await next.report(next.snapshot().reports[0].id)
    assert.ok(JSON.stringify(report.evidence).includes('Deferred evidence'))
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})
