import { z } from 'zod'
import { executionProposalSchema } from './executionProposal.ts'
import type { WorkItemTimelineEntry, WorkItemTimelineEntryInput } from './workItemTimeline.ts'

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
      provider: localProvider,
      model: z.string().min(1).max(200)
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

interface ExecutionProposalRunWorkItem {
  assistanceMode: boolean
  id: string
  timeline: readonly WorkItemTimelineEntry[]
}

export function executionProposalRunEntries(
  workItem: ExecutionProposalRunWorkItem,
  snapshot: ExecutionProposalRunSnapshot
): WorkItemTimelineEntryInput[] {
  if (!workItem.assistanceMode || workItem.id !== snapshot.workItemId) return []
  const runEntries = workItem.timeline.filter(({ agentRunId }) => agentRunId === snapshot.runId)
  if (
    runEntries.some(
      ({ type }) => type === 'execution_proposal_ready' || type === 'execution_proposal_failed'
    )
  )
    return []

  const entries: WorkItemTimelineEntryInput[] = runEntries.some(
    ({ type }) => type === 'execution_proposal_requested'
  )
    ? []
    : [
        {
          agentRunId: snapshot.runId,
          type: 'execution_proposal_requested',
          description: 'Execution proposal requested.'
        }
      ]
  if (snapshot.status === 'completed')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_ready',
      description: 'Execution proposal is ready.',
      payload: snapshot.result
    })
  else if (snapshot.status === 'failed' || snapshot.status === 'interrupted')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_failed',
      description: 'Execution proposal generation failed.',
      payload: {
        message:
          snapshot.status === 'failed'
            ? snapshot.message
            : 'Execution proposal generation was cancelled.'
      }
    })
  return entries
}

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
