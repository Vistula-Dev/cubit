import { z } from 'zod'

export const terminalScopeSchema = z
  .object({ projectId: z.uuid(), workItemId: z.uuid().nullable() })
  .strict()
export type TerminalScope = z.infer<typeof terminalScopeSchema>
const shellSchema = z.object({ id: z.string(), name: z.string() }).strict()
export type TerminalShell = z.infer<typeof shellSchema>
export const terminalRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('githubSignIn') }).strict(),
  z.object({ action: z.literal('shells') }).strict(),
  z
    .object({
      action: z.literal('open'),
      scope: terminalScopeSchema,
      shellId: z.string().optional(),
      columns: z.number().int().min(2).max(1_000),
      rows: z.number().int().min(1).max(1_000)
    })
    .strict(),
  z.object({ action: z.literal('attach'), sessionId: z.uuid() }).strict(),
  z.object({ action: z.literal('clear'), sessionId: z.uuid() }).strict(),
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
      workingDirectory: z.string().max(4096).optional(),
      shell: shellSchema.optional(),
      shells: z.array(shellSchema).optional()
    })
    .strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(300) }).strict()
])
export type TerminalReply = z.infer<typeof terminalReplySchema>
export const terminalEventSchema = z
  .object({ sessionId: z.uuid(), data: z.string().max(1_000_000), finished: z.boolean() })
  .strict()
export type TerminalEvent = z.infer<typeof terminalEventSchema>
export interface TerminalAPI {
  request: (request: TerminalRequest) => Promise<TerminalReply>
  onEvent: (listener: (event: TerminalEvent) => void) => () => void
}
