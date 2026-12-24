import type { RendererPerformanceSample } from '../../../shared/performance'

const maxBufferedCommits = 200
const maxBufferedInteractions = 200
const maxBufferedLongTasks = 100
const flushIntervalMs = 10_000

interface PendingSample {
  startupMilestones: Record<string, number>
  commits: Array<{ name: string; durationMs: number }>
  interactions: Array<{ name: string; durationMs: number }>
  longTasks: Array<{ name: string; durationMs: number }>
  counters: Record<string, number>
}

const pending: PendingSample = {
  startupMilestones: {},
  commits: [],
  interactions: [],
  longTasks: [],
  counters: {}
}

let installed = false
let dirty = false
let flushing = false

function roundMs(value: number): number {
  return Math.round(value * 100) / 100
}

function recordMilestone(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || name in pending.startupMilestones) return
  pending.startupMilestones[name] = roundMs(value)
  dirty = true
}

function buildPayload(): RendererPerformanceSample | null {
  if (!dirty) return null
  const sample: RendererPerformanceSample = {}
  if (Object.keys(pending.startupMilestones).length > 0) {
    sample.startupMilestones = { ...pending.startupMilestones }
    pending.startupMilestones = {}
  }
  if (pending.commits.length > 0) {
    sample.commits = pending.commits.splice(0, pending.commits.length)
  }
  if (pending.interactions.length > 0) {
    sample.interactions = pending.interactions.splice(0, pending.interactions.length)
  }
  if (pending.longTasks.length > 0) {
    sample.longTasks = pending.longTasks.splice(0, pending.longTasks.length)
  }
  if (Object.keys(pending.counters).length > 0) {
    sample.counters = { ...pending.counters }
    pending.counters = {}
  }
  dirty = false
  return Object.keys(sample).length > 0 ? sample : null
}

/** Sends buffered renderer performance samples to the main process if anything changed. */
export async function flushRendererPerformance(): Promise<void> {
  if (flushing || !dirty || typeof window === 'undefined' || !window.api?.performance) return
  const sample = buildPayload()
  if (!sample) return
  flushing = true
  try {
    await window.api.performance.request({ action: 'reportRenderer', sample })
  } catch {
    // Telemetry must never surface errors or disturb user workflows.
  } finally {
    flushing = false
  }
}

/** React Profiler callback that records commit timings without triggering React updates. */
export function recordReactCommit(id: string, _phase: string, actualDuration: number): void {
  if (!Number.isFinite(actualDuration) || actualDuration < 0) return
  if (pending.commits.length >= maxBufferedCommits) pending.commits.shift()
  pending.commits.push({ name: id, durationMs: roundMs(actualDuration) })
  pending.counters[`commit.${id}`] = (pending.counters[`commit.${id}`] ?? 0) + 1
  dirty = true
}

/** Installs passive renderer performance observers (paint, long tasks, and low-frequency flush). */
export function installRendererPerformanceTelemetry(): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  if (typeof PerformanceObserver !== 'undefined') {
    const supported = PerformanceObserver.supportedEntryTypes ?? []
    if (supported.includes('longtask')) {
      const longTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (pending.longTasks.length >= maxBufferedLongTasks) pending.longTasks.shift()
          pending.longTasks.push({
            name: entry.name || 'self',
            durationMs: roundMs(entry.duration)
          })
          dirty = true
        }
      })
      longTaskObserver.observe({ type: 'longtask', buffered: true })
    }
    if (supported.includes('event')) {
      const interactionObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.duration < 16) continue
          if (pending.interactions.length >= maxBufferedInteractions) pending.interactions.shift()
          pending.interactions.push({
            name: entry.name || 'event',
            durationMs: roundMs(entry.duration)
          })
          dirty = true
        }
      })
      interactionObserver.observe({
        type: 'event',
        buffered: true,
        durationThreshold: 16
      } as PerformanceObserverInit)
    }
    if (supported.includes('paint')) {
      const paintObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-paint') recordMilestone('rendererFirstPaint', entry.startTime)
          if (entry.name === 'first-contentful-paint')
            recordMilestone('rendererFirstContentfulPaint', entry.startTime)
        }
      })
      paintObserver.observe({ type: 'paint', buffered: true })
    }
  }

  requestAnimationFrame(() => {
    recordMilestone('rendererMounted', performance.now())
    void flushRendererPerformance()
  })

  window.addEventListener('cubit:perf-flush', () => {
    void flushRendererPerformance()
  })
  window.addEventListener('pagehide', () => {
    void flushRendererPerformance()
  })
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && dirty) void flushRendererPerformance()
  }, flushIntervalMs)
}
