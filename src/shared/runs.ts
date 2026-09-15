import { z } from 'zod'

const runId = z.uuid()
const text = z.string().min(1).max(100_000)

export const runRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('start'),
      runId,
      provider: z.enum(['ollama', 'lmstudio']),
      model: z.string().min(1).max(200),
      cwd: z.string().min(1).max(4096),
      sandbox: z.enum(['read-only', 'workspace-write']),
      approvalPolicy: z.enum(['never', 'on-request']),
      prompt: text,
      outputFormat: z.enum(['repository-summary']).optional()
    })
    .strict(),
  z.object({ action: z.literal('cancel'), runId }).strict()
])
export type RunRequest = z.infer<typeof runRequestSchema>
export type RunStartRequest = Extract<RunRequest, { action: 'start' }>

export const runEventSchema = z.discriminatedUnion('type', [
  z.object({ runId, type: z.literal('started'), message: z.literal('Run started.') }).strict(),
  z
    .object({
      runId,
      type: z.literal('completed'),
      message: z.literal('Run completed.'),
      output: text.optional()
    })
    .strict(),
  z
    .object({ runId, type: z.literal('interrupted'), message: z.literal('Run cancelled.') })
    .strict(),
  z.object({ runId, type: z.literal('failed'), message: z.string().min(1).max(300) }).strict()
])
export type RunEvent = z.infer<typeof runEventSchema>

export const runReplySchema = z
  .object({ accepted: z.boolean(), error: z.string().max(300).nullable() })
  .strict()
export type RunReply = z.infer<typeof runReplySchema>

export interface RunAPI {
  request: (request: RunRequest) => Promise<RunReply>
  onEvent: (listener: (event: RunEvent) => void) => () => void
}
