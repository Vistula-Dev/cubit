import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'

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
const openedTerminal = {
  sessionId: z.uuid(),
  workingDirectory: z.string().max(4096),
  shell: shellSchema
}
const terminalReplies = {
  success: {},
  failure: {},
  actions: {
    shells: { shells: z.array(shellSchema) },
    open: openedTerminal,
    githubSignIn: openedTerminal
  }
} satisfies ReplyContract
export type TerminalReply<Action extends TerminalRequest['action'] = TerminalRequest['action']> =
  ActionReply<typeof terminalReplies, Action>
export function terminalReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof terminalReplies, Request['action']>> {
  return replySchemaFor(terminalReplies, request)
}
export const terminalEventSchema = z
  .object({ sessionId: z.uuid(), data: z.string().max(1_000_000), finished: z.boolean() })
  .strict()
export type TerminalEvent = z.infer<typeof terminalEventSchema>
export interface TerminalAPI {
  request: <Request extends TerminalRequest>(
    request: Request
  ) => Promise<TerminalReply<Request['action']>>
  onEvent: (listener: (event: TerminalEvent) => void) => () => void
}
