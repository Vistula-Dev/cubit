import { z } from 'zod'
import { conversationModelTargetSchema, type ConversationModelTarget } from './conversations.ts'
import { executionProposalSchema } from './executionProposal.ts'
import { implementationPlanSchema } from './implementationPlan.ts'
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
  z
    .object({
      action: z.literal('startImplementationPlan'),
      runId,
      workItemId,
      target: conversationModelTargetSchema
    })
    .strict(),
  z.object({ action: z.literal('cancel'), runId }).strict()
])
export type AgentRunRequest = z.infer<typeof agentRunRequestSchema>
export type ExecutionProposalRunRequest = Extract<
  AgentRunRequest,
  { action: 'startExecutionProposal' }
>
export type ImplementationPlanRunRequest = Extract<
  AgentRunRequest,
  { action: 'startImplementationPlan' }
>

const executionProposalRun = { kind: z.literal('execution_proposal'), runId, workItemId }
const implementationPlanRun = { kind: z.literal('implementation_plan'), runId, workItemId }
const failureMessage = z.string().min(1).max(300)

export const executionProposalRunSnapshotSchema = z.discriminatedUnion('status', [
  z.object({ ...executionProposalRun, status: z.literal('running') }).strict(),
  z
    .object({
      ...executionProposalRun,
      status: z.literal('completed'),
      result: executionProposalSchema
    })
    .strict(),
  z
    .object({ ...executionProposalRun, status: z.literal('failed'), message: failureMessage })
    .strict(),
  z.object({ ...executionProposalRun, status: z.literal('interrupted') }).strict()
])
export const implementationPlanRunSnapshotSchema = z.discriminatedUnion('status', [
  z.object({ ...implementationPlanRun, status: z.literal('running') }).strict(),
  z
    .object({
      ...implementationPlanRun,
      status: z.literal('completed'),
      result: implementationPlanSchema
    })
    .strict(),
  z
    .object({
      ...implementationPlanRun,
      status: z.literal('failed'),
      message: failureMessage
    })
    .strict(),
  z.object({ ...implementationPlanRun, status: z.literal('interrupted') }).strict()
])
export const agentRunSnapshotSchema = z.union([
  executionProposalRunSnapshotSchema,
  implementationPlanRunSnapshotSchema
])
export type AgentRunSnapshot = z.infer<typeof agentRunSnapshotSchema>
export type ExecutionProposalRunSnapshot = z.infer<typeof executionProposalRunSnapshotSchema>
export type ImplementationPlanRunSnapshot = z.infer<typeof implementationPlanRunSnapshotSchema>

interface AgentRunWorkItem {
  assistanceMode: boolean
  id: string
  timeline: readonly WorkItemTimelineEntry[]
}

export function executionProposalRunEntries(
  workItem: AgentRunWorkItem,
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

export function implementationPlanRunEntries(
  workItem: AgentRunWorkItem,
  snapshot: ImplementationPlanRunSnapshot,
  target?: ConversationModelTarget
): WorkItemTimelineEntryInput[] {
  if (!workItem.assistanceMode || workItem.id !== snapshot.workItemId) return []
  const runEntries = workItem.timeline.filter(({ agentRunId }) => agentRunId === snapshot.runId)
  if (
    runEntries.some(
      ({ type }) => type === 'implementation_plan_ready' || type === 'implementation_plan_failed'
    )
  )
    return []

  const entries: WorkItemTimelineEntryInput[] = runEntries.some(
    ({ type }) => type === 'implementation_plan_requested'
  )
    ? []
    : [
        {
          agentRunId: snapshot.runId,
          type: 'implementation_plan_requested',
          description: 'Implementation plan requested.',
          ...(target ? { payload: { target } } : {})
        }
      ]
  if (snapshot.status === 'completed')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'implementation_plan_ready',
      description: 'Implementation plan is ready.',
      payload: snapshot.result
    })
  else if (snapshot.status === 'failed' || snapshot.status === 'interrupted')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'implementation_plan_failed',
      description: 'Implementation plan generation failed.',
      payload: {
        message:
          snapshot.status === 'failed'
            ? snapshot.message
            : 'Implementation plan generation was cancelled.'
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
  onEvent: (listener: (snapshot: AgentRunSnapshot) => void) => () => void
}
