import { z } from 'zod'
import { conversationModelTargetSchema, type ConversationModelTarget } from './conversations.ts'
import { difficultyEstimateSchema } from './difficultyEstimate.ts'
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
      action: z.literal('startDifficultyEstimate'),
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
export type DifficultyEstimateRunRequest = Extract<
  AgentRunRequest,
  { action: 'startDifficultyEstimate' }
>
export type ImplementationPlanRunRequest = Extract<
  AgentRunRequest,
  { action: 'startImplementationPlan' }
>

const difficultyEstimateRun = { kind: z.literal('difficulty_estimate'), runId, workItemId }
const implementationPlanRun = { kind: z.literal('implementation_plan'), runId, workItemId }
const failureMessage = z.string().min(1).max(300)

export const difficultyEstimateRunSnapshotSchema = z.discriminatedUnion('status', [
  z.object({ ...difficultyEstimateRun, status: z.literal('running') }).strict(),
  z
    .object({
      ...difficultyEstimateRun,
      status: z.literal('completed'),
      result: difficultyEstimateSchema
    })
    .strict(),
  z
    .object({ ...difficultyEstimateRun, status: z.literal('failed'), message: failureMessage })
    .strict(),
  z.object({ ...difficultyEstimateRun, status: z.literal('interrupted') }).strict()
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
  difficultyEstimateRunSnapshotSchema,
  implementationPlanRunSnapshotSchema
])
export type AgentRunSnapshot = z.infer<typeof agentRunSnapshotSchema>
export type DifficultyEstimateRunSnapshot = z.infer<typeof difficultyEstimateRunSnapshotSchema>
export type ImplementationPlanRunSnapshot = z.infer<typeof implementationPlanRunSnapshotSchema>

interface AgentRunWorkItem {
  assistanceMode: boolean
  id: string
  timeline: readonly WorkItemTimelineEntry[]
}

export function difficultyEstimateRunEntries(
  workItem: AgentRunWorkItem,
  snapshot: DifficultyEstimateRunSnapshot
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
          description: 'Difficulty estimate requested.'
        }
      ]
  if (snapshot.status === 'completed')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_ready',
      description: 'Difficulty estimate is ready.',
      payload: snapshot.result
    })
  else if (snapshot.status === 'failed' || snapshot.status === 'interrupted')
    entries.push({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_failed',
      description: 'Difficulty estimate generation failed.',
      payload: {
        message:
          snapshot.status === 'failed'
            ? snapshot.message
            : 'Difficulty estimate generation was cancelled.'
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
