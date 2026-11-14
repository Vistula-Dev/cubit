import { z } from 'zod'

export const diagnosticTriggerSchema = z.enum([
  'manual',
  'renderer-crash',
  'unexpected-shutdown',
  'app-error',
  'failed-run'
])
export type DiagnosticTrigger = z.infer<typeof diagnosticTriggerSchema>

export const diagnosticReportSchema = z.object({
  id: z.uuid(),
  formatVersion: z.literal(1),
  sessionId: z.uuid(),
  trigger: diagnosticTriggerSchema,
  capturedAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  occurrences: z.number().int().positive(),
  seen: z.boolean(),
  app: z.object({ version: z.string(), electron: z.string(), platform: z.string() }),
  error: z.string(),
  workItemIds: z.array(z.string()),
  evidence: z.unknown(),
  limitations: z.array(z.string())
})
export type DiagnosticReport = z.infer<typeof diagnosticReportSchema>
export const diagnosticSummarySchema = diagnosticReportSchema.omit({
  evidence: true,
  sessionId: true,
  app: true,
  workItemIds: true,
  limitations: true
})
export type DiagnosticSummary = z.infer<typeof diagnosticSummarySchema>
export const diagnosticRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('acknowledge') }).strict(),
  z.object({ action: z.literal('delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('save'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('export'), workItemId: z.uuid() }).strict(),
  z.object({ action: z.literal('context'), workItemId: z.uuid().nullable() }).strict(),
  z.object({ action: z.literal('error'), message: z.string().min(1).max(20_000) }).strict()
])
export type DiagnosticRequest = z.infer<typeof diagnosticRequestSchema>
export const diagnosticReplySchema = z.object({
  reports: z.array(diagnosticSummarySchema),
  noticeCount: z.number().int().nonnegative(),
  error: z.string().optional()
})
export type DiagnosticReply = z.infer<typeof diagnosticReplySchema>
export interface DiagnosticAPI {
  request: (request: DiagnosticRequest) => Promise<DiagnosticReply>
}
