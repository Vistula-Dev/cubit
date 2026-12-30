import { performance } from 'node:perf_hooks'
import type {
  PerformanceCategory,
  PerformanceMetricSummary,
  PerformanceSlowEvent,
  PerformanceSnapshot,
  RendererPerformanceSample
} from '../../shared/performance.ts'

export interface PerformanceThresholds {
  ipc: number
  persistence: number
  git: number
  provider: number
  rendererCommit: number
  rendererInteraction: number
  rendererLongTask: number
}

const defaultThresholds: PerformanceThresholds = {
  ipc: 50,
  persistence: 40,
  git: 150,
  provider: 500,
  rendererCommit: 16,
  rendererInteraction: 100,
  rendererLongTask: 50
}

const maxSamplesPerMetric = 200
const maxSlowEvents = 100

interface MetricBucket {
  count: number
  totalMs: number
  maxMs: number
  lastMs: number
  slowCount: number
  samples: number[]
  nextIndex: number
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100
}

function roundMB(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}

function recordBucket(
  buckets: Map<string, MetricBucket>,
  key: string,
  durationMs: number,
  isSlow: boolean
): void {
  let bucket = buckets.get(key)
  if (!bucket) {
    bucket = {
      count: 0,
      totalMs: 0,
      maxMs: 0,
      lastMs: 0,
      slowCount: 0,
      samples: [],
      nextIndex: 0
    }
    buckets.set(key, bucket)
  }
  bucket.count++
  bucket.totalMs += durationMs
  bucket.lastMs = durationMs
  if (durationMs > bucket.maxMs) bucket.maxMs = durationMs
  if (isSlow) bucket.slowCount++
  if (bucket.samples.length < maxSamplesPerMetric) {
    bucket.samples.push(durationMs)
  } else {
    bucket.samples[bucket.nextIndex] = durationMs
    bucket.nextIndex = (bucket.nextIndex + 1) % maxSamplesPerMetric
  }
}

function summarizeBuckets(
  buckets: Map<string, MetricBucket>
): Record<string, PerformanceMetricSummary> {
  const result: Record<string, PerformanceMetricSummary> = {}
  for (const [key, bucket] of buckets) {
    const sorted = [...bucket.samples].sort((a, b) => a - b)
    const p95Index =
      sorted.length === 0 ? 0 : Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
    result[key] = {
      count: bucket.count,
      totalMs: roundMs(bucket.totalMs),
      avgMs: roundMs(bucket.count > 0 ? bucket.totalMs / bucket.count : 0),
      p95Ms: roundMs(sorted[p95Index] ?? 0),
      maxMs: roundMs(bucket.maxMs),
      lastMs: roundMs(bucket.lastMs),
      slowCount: bucket.slowCount
    }
  }
  return result
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

function pushSlowEvent(list: PerformanceSlowEvent[], event: PerformanceSlowEvent): void {
  if (list.length >= maxSlowEvents) list.shift()
  list.push(event)
}

/**
 * Bounded, low-overhead runtime performance tracker for Cubit's main and renderer processes.
 * Retains fixed-size ring buffers so instrumentation never leaks memory or blocks hot paths.
 */
export class PerformanceTracker {
  private readonly thresholds: PerformanceThresholds
  private readonly logSlowEvents: boolean
  private startedAt = new Date().toISOString()
  private startOrigin = performance.now()
  private readonly startupMilestones = new Map<string, number>()

  private readonly mainBuckets = new Map<string, MetricBucket>()
  private readonly mainCounters = new Map<string, number>()
  private readonly mainSlowEvents: PerformanceSlowEvent[] = []

  private readonly rendererBuckets = new Map<string, MetricBucket>()
  private readonly rendererCounters = new Map<string, number>()
  private readonly rendererSlowEvents: PerformanceSlowEvent[] = []
  private rendererLongTaskCount = 0
  private rendererMaxLongTaskMs = 0

  constructor(options?: { thresholds?: Partial<PerformanceThresholds>; logSlowEvents?: boolean }) {
    this.thresholds = { ...defaultThresholds, ...options?.thresholds }
    this.logSlowEvents = options?.logSlowEvents ?? process.env.CUBIT_PERF_LOG === '1'
  }

  markStartup(name: string): number {
    const elapsed = roundMs(Math.max(0, performance.now() - this.startOrigin))
    if (!this.startupMilestones.has(name)) this.startupMilestones.set(name, elapsed)
    return elapsed
  }

  increment(name: string, by = 1): void {
    this.mainCounters.set(name, (this.mainCounters.get(name) ?? 0) + by)
  }

  recordMain(
    category: Exclude<
      PerformanceCategory,
      'renderer-commit' | 'renderer-interaction' | 'renderer-longtask'
    >,
    name: string,
    durationMs: number,
    detail?: string
  ): void {
    const clamped = Math.max(0, durationMs)
    const threshold = this.thresholdFor(category)
    const isSlow = threshold !== undefined && clamped >= threshold
    recordBucket(this.mainBuckets, name, clamped, isSlow)
    if (isSlow) {
      const event: PerformanceSlowEvent = {
        recordedAt: new Date().toISOString(),
        process: 'main',
        category,
        name,
        durationMs: roundMs(clamped),
        ...(detail ? { detail: detail.slice(0, 240) } : {})
      }
      pushSlowEvent(this.mainSlowEvents, event)
      if (this.logSlowEvents)
        console.warn(`[perf:main] slow ${category} "${name}" took ${event.durationMs}ms`)
    }
  }

  measure<T>(
    category: Exclude<
      PerformanceCategory,
      'renderer-commit' | 'renderer-interaction' | 'renderer-longtask'
    >,
    name: string,
    operation: () => T,
    detail?: string
  ): T {
    const start = performance.now()
    try {
      const result = operation()
      if (isPromiseLike(result)) {
        return Promise.resolve(result).finally(() => {
          this.recordMain(category, name, performance.now() - start, detail)
        }) as unknown as T
      }
      this.recordMain(category, name, performance.now() - start, detail)
      return result
    } catch (error) {
      this.recordMain(category, name, performance.now() - start, detail)
      throw error
    }
  }

  ingestRenderer(sample: RendererPerformanceSample): void {
    if (sample.startupMilestones) {
      for (const [name, value] of Object.entries(sample.startupMilestones)) {
        if (!this.startupMilestones.has(name)) this.startupMilestones.set(name, roundMs(value))
      }
    }
    if (sample.commits) {
      for (const commit of sample.commits) {
        const isSlow = commit.durationMs >= this.thresholds.rendererCommit
        recordBucket(this.rendererBuckets, `commit.${commit.name}`, commit.durationMs, isSlow)
        if (isSlow) {
          const event: PerformanceSlowEvent = {
            recordedAt: new Date().toISOString(),
            process: 'renderer',
            category: 'renderer-commit',
            name: commit.name,
            durationMs: roundMs(commit.durationMs)
          }
          pushSlowEvent(this.rendererSlowEvents, event)
          if (this.logSlowEvents)
            console.warn(`[perf:renderer] slow commit "${commit.name}" took ${event.durationMs}ms`)
        }
      }
    }
    if (sample.interactions) {
      for (const interaction of sample.interactions) {
        const isSlow = interaction.durationMs >= this.thresholds.rendererInteraction
        recordBucket(
          this.rendererBuckets,
          `interaction.${interaction.name}`,
          interaction.durationMs,
          isSlow
        )
        if (isSlow) {
          const event: PerformanceSlowEvent = {
            recordedAt: new Date().toISOString(),
            process: 'renderer',
            category: 'renderer-interaction',
            name: interaction.name,
            durationMs: roundMs(interaction.durationMs)
          }
          pushSlowEvent(this.rendererSlowEvents, event)
          if (this.logSlowEvents)
            console.warn(
              `[perf:renderer] slow interaction "${interaction.name}" took ${event.durationMs}ms`
            )
        }
      }
    }
    if (sample.longTasks) {
      for (const task of sample.longTasks) {
        this.rendererLongTaskCount++
        if (task.durationMs > this.rendererMaxLongTaskMs)
          this.rendererMaxLongTaskMs = task.durationMs
        const isSlow = task.durationMs >= this.thresholds.rendererLongTask
        recordBucket(this.rendererBuckets, `longtask.${task.name}`, task.durationMs, isSlow)
        if (isSlow) {
          const event: PerformanceSlowEvent = {
            recordedAt: new Date().toISOString(),
            process: 'renderer',
            category: 'renderer-longtask',
            name: task.name,
            durationMs: roundMs(task.durationMs)
          }
          pushSlowEvent(this.rendererSlowEvents, event)
          if (this.logSlowEvents)
            console.warn(`[perf:renderer] long task "${task.name}" took ${event.durationMs}ms`)
        }
      }
    }
    if (sample.counters) {
      for (const [name, count] of Object.entries(sample.counters)) {
        this.rendererCounters.set(name, (this.rendererCounters.get(name) ?? 0) + count)
      }
    }
  }

  reset(): void {
    this.mainBuckets.clear()
    this.mainCounters.clear()
    this.mainSlowEvents.length = 0
    this.rendererBuckets.clear()
    this.rendererCounters.clear()
    this.rendererSlowEvents.length = 0
    this.rendererLongTaskCount = 0
    this.rendererMaxLongTaskMs = 0
  }

  snapshot(): PerformanceSnapshot {
    const memory = process.memoryUsage()
    return {
      startedAt: this.startedAt,
      uptimeMs: roundMs(Math.max(0, performance.now() - this.startOrigin)),
      startupMilestones: Object.fromEntries(this.startupMilestones),
      main: {
        metrics: summarizeBuckets(this.mainBuckets),
        slowEvents: [...this.mainSlowEvents],
        counters: Object.fromEntries(this.mainCounters),
        memoryMB: {
          rss: roundMB(memory.rss),
          heapUsed: roundMB(memory.heapUsed),
          heapTotal: roundMB(memory.heapTotal)
        }
      },
      renderer: {
        metrics: summarizeBuckets(this.rendererBuckets),
        slowEvents: [...this.rendererSlowEvents],
        counters: Object.fromEntries(this.rendererCounters),
        longTaskCount: this.rendererLongTaskCount,
        maxLongTaskMs: roundMs(this.rendererMaxLongTaskMs)
      }
    }
  }

  private thresholdFor(
    category: Exclude<
      PerformanceCategory,
      'renderer-commit' | 'renderer-interaction' | 'renderer-longtask'
    >
  ): number | undefined {
    switch (category) {
      case 'ipc':
        return this.thresholds.ipc
      case 'persistence':
        return this.thresholds.persistence
      case 'git':
        return this.thresholds.git
      case 'provider':
        return this.thresholds.provider
      case 'startup':
        return undefined
    }
  }
}
