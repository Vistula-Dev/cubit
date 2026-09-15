import { z } from 'zod'
import { executionProposalSchema } from './executionProposal.ts'

const runId = z.uuid()
const workItemId = z.uuid()
const localProvider = z.enum(['ollama', 'lmstudio'])

export const agentRunRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }).strict(),
  z.object({ action: z.literal('discard'), workItemId }).strict(),
  z
    .object({
      action: z.literal('startExecutionProposal'),
      runId,
      workItemId,
      workItemName: z.string().min(1).max(200),
      workItemDescription: z.string().max(100_000),
      provider: localProvider,
      model: z.string().min(1).max(200),
      cwd: z.string().min(1).max(4096)
    })
    .strict(),
  z.object({ action: z.literal('cancel'), runId }).strict()
])
export type AgentRunRequest = z.infer<typeof agentRunRequestSchema>
export type ExecutionProposalRunRequest = Extract<
  AgentRunRequest,
  { action: 'startExecutionProposal' }
>

export const agentRunSnapshotSchema = z.discriminatedUnion('status', [
  z.object({ runId, workItemId, status: z.literal('running') }).strict(),
  z
    .object({
      runId,
      workItemId,
      status: z.literal('completed'),
      result: executionProposalSchema
    })
    .strict(),
  z
    .object({
      runId,
      workItemId,
      status: z.literal('failed'),
      message: z.string().min(1).max(300)
    })
    .strict(),
  z.object({ runId, workItemId, status: z.literal('interrupted') }).strict()
])
export type ExecutionProposalRunSnapshot = z.infer<typeof agentRunSnapshotSchema>

export const agentRunReplySchema = z
  .object({
    accepted: z.boolean(),
    error: z.string().max(300).nullable(),
    runs: z.array(agentRunSnapshotSchema)
  })
  .strict()
export type AgentRunReply = z.infer<typeof agentRunReplySchema>

export interface AgentRunAPI {
  request: (request: AgentRunRequest) => Promise<AgentRunReply>
  onEvent: (listener: (snapshot: ExecutionProposalRunSnapshot) => void) => () => void
}
