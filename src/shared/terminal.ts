import { z } from 'zod'

export const terminalRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), workItemId: z.uuid() }).strict(),
  z
    .object({ action: z.literal('execute'), sessionId: z.uuid(), command: z.string().max(10_000) })
    .strict(),
  z
    .object({ action: z.literal('input'), sessionId: z.uuid(), data: z.string().max(100_000) })
    .strict(),
  z
    .object({
      action: z.literal('resize'),
      sessionId: z.uuid(),
      columns: z.number().int().min(1).max(1_000),
      rows: z.number().int().min(1).max(1_000)
    })
    .strict(),
  z.object({ action: z.literal('close'), sessionId: z.uuid() }).strict()
])
export type TerminalRequest = z.infer<typeof terminalRequestSchema>

export const terminalReplySchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      sessionId: z.uuid().optional(),
      workingDirectory: z.string().max(4096).optional()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(300) }).strict()
])
export type TerminalReply = z.infer<typeof terminalReplySchema>

export const terminalEventSchema = z
  .object({
    sessionId: z.uuid(),
    data: z.string().max(1_000_000),
    finished: z.boolean()
  })
  .strict()
export type TerminalEvent = z.infer<typeof terminalEventSchema>

export interface TerminalAPI {
  request: (request: TerminalRequest) => Promise<TerminalReply>
  onEvent: (listener: (event: TerminalEvent) => void) => () => void
}
