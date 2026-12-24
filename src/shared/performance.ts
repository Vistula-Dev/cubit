import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

export const performanceCategorySchema = z.enum([
  'startup',
  'ipc',
  'persistence',
  'git',
  'provider',
  'renderer-commit',
  'renderer-interaction',
  'renderer-longtask'
])
export type PerformanceCategory = z.infer<typeof performanceCategorySchema>

export const performanceMetricSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  totalMs: z.number().nonnegative(),
  avgMs: z.number().nonnegative(),
  p95Ms: z.number().nonnegative(),
  maxMs: z.number().nonnegative(),
  lastMs: z.number().nonnegative(),
  slowCount: z.number().int().nonnegative()
})
export type PerformanceMetricSummary = z.infer<typeof performanceMetricSummarySchema>

export const performanceSlowEventSchema = z.object({
  recordedAt: z.iso.datetime(),
  process: z.enum(['main', 'renderer']),
  category: performanceCategorySchema,
  name: z.string().min(1).max(160),
  durationMs: z.number().nonnegative(),
  detail: z.string().max(240).optional()
})
export type PerformanceSlowEvent = z.infer<typeof performanceSlowEventSchema>

export const performanceProcessMetricsSchema = z.object({
  metrics: z.record(z.string(), performanceMetricSummarySchema),
  slowEvents: z.array(performanceSlowEventSchema),
  counters: z.record(z.string(), z.number().int().nonnegative())
})
export type PerformanceProcessMetrics = z.infer<typeof performanceProcessMetricsSchema>

export const performanceSnapshotSchema = z.object({
  startedAt: z.iso.datetime(),
  uptimeMs: z.number().nonnegative(),
  startupMilestones: z.record(z.string(), z.number().nonnegative()),
  main: performanceProcessMetricsSchema.extend({
    memoryMB: z.object({
      rss: z.number().nonnegative(),
      heapUsed: z.number().nonnegative(),
      heapTotal: z.number().nonnegative()
    })
  }),
  renderer: performanceProcessMetricsSchema.extend({
    longTaskCount: z.number().int().nonnegative(),
    maxLongTaskMs: z.number().nonnegative()
  })
})
export type PerformanceSnapshot = z.infer<typeof performanceSnapshotSchema>

export const rendererPerformanceSampleSchema = z
  .object({
    startupMilestones: z.record(z.string().min(1).max(80), z.number().nonnegative()).optional(),
    commits: z
      .array(
        z.object({
          name: z.string().min(1).max(120),
          durationMs: z.number().nonnegative()
        })
      )
      .max(500)
      .optional(),
    interactions: z
      .array(
        z.object({
          name: z.string().min(1).max(120),
          durationMs: z.number().nonnegative()
        })
      )
      .max(200)
      .optional(),
    longTasks: z
      .array(
        z.object({
          name: z.string().min(1).max(120),
          durationMs: z.number().nonnegative()
        })
      )
      .max(200)
      .optional(),
    counters: z.record(z.string().min(1).max(120), z.number().int().nonnegative()).optional()
  })
  .strict()
export type RendererPerformanceSample = z.infer<typeof rendererPerformanceSampleSchema>

export const performanceRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('snapshot') }).strict(),
  z.object({ action: z.literal('reset') }).strict(),
  z
    .object({
      action: z.literal('reportRenderer'),
      sample: rendererPerformanceSampleSchema
    })
    .strict()
])
export type PerformanceRequest = z.infer<typeof performanceRequestSchema>

const performanceState = {
  snapshot: performanceSnapshotSchema
}
const performanceReplies = {
  success: performanceState,
  failure: performanceState,
  actions: {}
} satisfies ReplyContract

export const performanceReplySchema = replySchemaFor(performanceReplies, { action: 'snapshot' })
export type PerformanceReply = ActionReply<typeof performanceReplies, PerformanceRequest['action']>

export interface PerformanceAPI {
  request: (request: PerformanceRequest) => Promise<PerformanceReply>
}
