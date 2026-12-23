import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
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
    cleanup: () => rm(path, { recursive: true, force: true })
  }
}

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
    const text = await readFile(join(f.path, 'diagnostics', 'reports.json'), 'utf8')
    for (const secret of ['private-value', 'alice@example.com', 'Alice'])
      assert.ok(!text.includes(secret))
    for (let i = 0; i < 12; i++) await f.service.capture('app-error', `failure ${i}`)
    assert.equal(f.service.snapshot().reports.length, 10)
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
    const next = f.create()
    await next.initialize()
    const report = next.report(next.snapshot().reports[0].id)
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
      !JSON.stringify(next.report(next.snapshot().reports[0].id)).includes('never-share-this')
    )
    await next.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('corrupt diagnostic storage stays visible without overwriting it or recursing', async () => {
  const f = await fixture()
  try {
    const { writeFile } = await import('node:fs/promises')
    await f.service.closeClean()
    await writeFile(join(f.path, 'diagnostics', 'reports.json'), 'corrupt')
    const next = f.create()
    await next.initialize()
    await next.capture('app-error', 'unexpected')
    assert.equal(next.snapshot().ok, false)
    assert.equal(await readFile(join(f.path, 'diagnostics', 'reports.json'), 'utf8'), 'corrupt')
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
    await mkdir(join(f.path, 'diagnostics', 'reports.json'))
    await f.service.capture('renderer-crash', 'Renderer crashed')
    assert.equal(f.service.snapshot().ok, false)
    const marker = JSON.parse(await readFile(join(f.path, 'diagnostics', 'session.json'), 'utf8'))
    assert.equal(marker.crashCaptured, false)
    await f.service.closeClean()
  } finally {
    await f.cleanup()
  }
})

test('fatal evidence survives a late regular-store snapshot replacing the shared report file', async () => {
  const f = await fixture()
  try {
    await f.service.capture('app-error', 'Earlier nonfatal report')
    const reportsPath = join(f.path, 'diagnostics', 'reports.json')
    const earlierSnapshot = await readFile(reportsPath, 'utf8')
    f.service.captureFatal(new Error('Fatal evidence must survive'))
    // A previously started asynchronous write can finish after the fatal observer.
    await writeFile(reportsPath, earlierSnapshot)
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
    const report = f.service.report(f.service.snapshot().reports[0].id)
    assert.deepEqual(report.workItemIds, [first.id])
    assert.ok(!JSON.stringify(report.evidence).includes('Viewed later'))
    await f.service.closeClean()
  } finally {
    await f.cleanup()
  }
})
