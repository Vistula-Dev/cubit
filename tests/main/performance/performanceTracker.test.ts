import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DiagnosticService } from '../../../src/main/diagnostics/DiagnosticService.ts'
import { PerformanceTracker } from '../../../src/main/performance/PerformanceTracker.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { git, setGitObserver } from '../../../src/main/repository/git.ts'

test('PerformanceTracker computes summary statistics, p95, and bounds slow-event history', () => {
  const tracker = new PerformanceTracker({
    thresholds: { ipc: 20, persistence: 10, git: 50, provider: 100 },
    logSlowEvents: false
  })

  for (let ms = 1; ms <= 100; ms++) tracker.recordMain('ipc', 'projects:request.state', ms)
  tracker.increment('ipc.broadcast.projects:changed', 3)
  tracker.markStartup('appReady')

  const snapshot = tracker.snapshot()
  const metric = snapshot.main.metrics['projects:request.state']
  assert.equal(metric.count, 100)
  assert.equal(metric.maxMs, 100)
  assert.equal(metric.p95Ms, 95)
  assert.equal(metric.avgMs, 50.5)
  assert.equal(metric.slowCount, 81)
  assert.equal(snapshot.main.counters['ipc.broadcast.projects:changed'], 3)
  assert.equal(typeof snapshot.startupMilestones.appReady, 'number')

  for (let i = 0; i < 150; i++) tracker.recordMain('persistence', 'persistence.write', 50 + i)
  assert.equal(tracker.snapshot().main.slowEvents.length, 100)
})

test('PerformanceTracker measures sync and async operations, ingests renderer samples, and resets cleanly', async () => {
  const tracker = new PerformanceTracker({ logSlowEvents: false })

  const syncValue = tracker.measure('ipc', 'sync.op', () => 42)
  assert.equal(syncValue, 42)

  const asyncValue = await tracker.measure('persistence', 'async.op', async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    return 'ok'
  })
  assert.equal(asyncValue, 'ok')

  tracker.ingestRenderer({
    startupMilestones: { rendererMounted: 120.5 },
    commits: [
      { name: 'CubitApp', durationMs: 4.2 },
      { name: 'CubitApp', durationMs: 28.4 }
    ],
    longTasks: [{ name: 'self', durationMs: 74.5 }],
    counters: { 'commit.CubitApp': 2 }
  })

  const beforeReset = tracker.snapshot()
  assert.equal(beforeReset.main.metrics['sync.op'].count, 1)
  assert.equal(beforeReset.main.metrics['async.op'].count, 1)
  assert.equal(beforeReset.startupMilestones.rendererMounted, 120.5)
  assert.equal(beforeReset.renderer.metrics['commit.CubitApp'].count, 2)
  assert.equal(beforeReset.renderer.metrics['commit.CubitApp'].slowCount, 1)
  assert.equal(beforeReset.renderer.longTaskCount, 1)
  assert.equal(beforeReset.renderer.maxLongTaskMs, 74.5)

  tracker.reset()
  const afterReset = tracker.snapshot()
  assert.deepEqual(afterReset.main.metrics, {})
  assert.deepEqual(afterReset.renderer.metrics, {})
  assert.equal(afterReset.renderer.longTaskCount, 0)
  // Startup milestones are preserved across benchmark phase resets.
  assert.equal(afterReset.startupMilestones.rendererMounted, 120.5)
})

test('git observer reports subcommand and duration without altering git behavior', async () => {
  const calls: Array<{ subcommand: string; durationMs: number }> = []
  setGitObserver((subcommand, durationMs) => calls.push({ subcommand, durationMs }))
  try {
    const version = await git(process.cwd(), ['--version'])
    assert.match(version, /git version/i)
    assert.equal(calls.length, 1)
    assert.ok(calls[0].durationMs >= 0)
  } finally {
    setGitObserver(undefined)
  }
})

test('DiagnosticService includes performance telemetry snapshot inside captured report evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cubit-perf-diag-'))
  try {
    const tracker = new PerformanceTracker({ logSlowEvents: false })
    tracker.markStartup('appReady')
    tracker.recordMain('ipc', 'projects:request.state', 12)
    const persistence = new PersistenceService(dir, undefined, { performance: tracker })
    const diagnostics = new DiagnosticService(
      dir,
      persistence,
      async () => dir,
      { version: '0.1.2', electron: '39.0.0', platform: process.platform },
      () => tracker.snapshot()
    )
    await diagnostics.initialize()
    await diagnostics.capture('app-error', 'Simulated error for perf evidence check')
    const summary = diagnostics.snapshot().reports[0]
    assert.ok(summary)
    const report = await diagnostics.report(summary.id)
    const evidence = report.evidence as {
      performance?: {
        startupMilestones: Record<string, number>
        main: { metrics: Record<string, { count: number }> }
      }
    }
    assert.ok(evidence.performance)
    assert.equal(typeof evidence.performance.startupMilestones.appReady, 'number')
    assert.equal(evidence.performance.main.metrics['projects:request.state'].count, 1)
    await diagnostics.closeClean()
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})
