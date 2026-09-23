import { z } from 'zod'
import { conversationModelTargetSchema, type ConversationModelTarget } from './conversations.ts'
import { executionProposalSchema, type ExecutionProposal } from './executionProposal.ts'
import { implementationPlanSchema, type ImplementationPlan } from './implementationPlan.ts'

export const timelineEntryLevels = [
  'fate',
  'decision',
  'error',
  'warning',
  'info',
  'debug'
] as const

export type TimelineEntryLevel = (typeof timelineEntryLevels)[number]

export const workItemTimelineEntryTypes = [
  'work_item_created',
  'execution_proposal_requested',
  'execution_proposal_ready',
  'execution_proposal_failed',
  'implementation_plan_requested',
  'implementation_plan_ready',
  'implementation_plan_failed',
  'implementation_plan_accepted',
  'implementation_plan_rejected',
  'moved_to_draft',
  'moved_to_planning',
  'moved_to_implementing',
  'moved_to_review',
  'moved_to_complete'
] as const

export type WorkItemTimelineEntryType = (typeof workItemTimelineEntryTypes)[number]

export const workItemTimelineEntryCatalog = {
  work_item_created: { label: 'Work Item Created', level: 'fate' },
  execution_proposal_requested: { label: 'Execution Proposal Requested', level: 'decision' },
  execution_proposal_ready: { label: 'Execution Proposal Ready', level: 'info' },
  execution_proposal_failed: { label: 'Execution Proposal Failed', level: 'error' },
  implementation_plan_requested: { label: 'Implementation Plan Requested', level: 'decision' },
  implementation_plan_ready: { label: 'Implementation Plan Ready', level: 'info' },
  implementation_plan_failed: { label: 'Implementation Plan Failed', level: 'error' },
  implementation_plan_accepted: { label: 'Implementation Plan Accepted', level: 'decision' },
  implementation_plan_rejected: { label: 'Implementation Plan Rejected', level: 'decision' },
  moved_to_draft: { label: 'Moved to Draft', level: 'decision' },
  moved_to_planning: { label: 'Moved to Planning', level: 'decision' },
  moved_to_implementing: { label: 'Moved to Implementing', level: 'decision' },
  moved_to_review: { label: 'Moved to Review', level: 'decision' },
  moved_to_complete: { label: 'Moved to Complete', level: 'decision' }
} as const satisfies Record<WorkItemTimelineEntryType, { label: string; level: TimelineEntryLevel }>

const baseEntry = {
  id: z.uuid(),
  timestamp: z.iso.datetime(),
  agentRunId: z.uuid().optional(),
  description: z
    .string()
    .min(1)
    .max(300)
    .refine((value) => !/[\r\n]/.test(value))
}

const entryWithoutPayloadSchema = z
  .object({
    ...baseEntry,
    type: z.enum([
      'work_item_created',
      'execution_proposal_requested',
      'implementation_plan_accepted',
      'moved_to_draft',
      'moved_to_planning',
      'moved_to_implementing',
      'moved_to_review',
      'moved_to_complete'
    ])
  })
  .strict()

export const workItemTimelineEntrySchema = z.discriminatedUnion('type', [
  entryWithoutPayloadSchema,
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_plan_requested'),
      payload: z.object({ target: conversationModelTargetSchema }).strict().optional()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('execution_proposal_ready'),
      payload: executionProposalSchema
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('execution_proposal_failed'),
      payload: z.object({ message: z.string().min(1).max(300) }).strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_plan_ready'),
      payload: implementationPlanSchema
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_plan_failed'),
      payload: z.object({ message: z.string().min(1).max(300) }).strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_plan_rejected'),
      payload: z.object({ comment: z.string().trim().min(1).max(100_000) }).strict()
    })
    .strict()
])

export type WorkItemTimelineEntry = z.infer<typeof workItemTimelineEntrySchema>

type WithoutTimelineIdentity<Entry> = Entry extends unknown
  ? Omit<Entry, 'id' | 'timestamp'>
  : never

export type WorkItemTimelineEntryInput = WithoutTimelineIdentity<WorkItemTimelineEntry>

export function createWorkItemTimelineEntry(
  input: WorkItemTimelineEntryInput,
  timestamp: string = new Date().toISOString()
): WorkItemTimelineEntry {
  return workItemTimelineEntrySchema.parse({
    ...input,
    id: crypto.randomUUID(),
    timestamp
  })
}

export function getCurrentWorkItemTimeline(
  timeline: readonly WorkItemTimelineEntry[]
): readonly WorkItemTimelineEntry[] {
  const resetIndex = timeline.findLastIndex(({ type }) => type === 'moved_to_draft')
  return resetIndex < 0 ? timeline : timeline.slice(resetIndex)
}

export function getCurrentExecutionProposal(
  timeline: readonly WorkItemTimelineEntry[]
): ExecutionProposal | null {
  const entry = getCurrentWorkItemTimeline(timeline)
    .toReversed()
    .find(({ type }) => type === 'execution_proposal_ready')
  return entry?.type === 'execution_proposal_ready' ? entry.payload : null
}

export interface ImplementationPlanCorrection {
  previousPlan: ImplementationPlan
  rejectionComment: string
}

export type ImplementationPlanVersion = Extract<
  WorkItemTimelineEntry,
  { type: 'implementation_plan_ready' }
>

export function getCurrentImplementationPlanVersions(
  timeline: readonly WorkItemTimelineEntry[]
): ImplementationPlanVersion[] {
  return getCurrentWorkItemTimeline(timeline).filter(
    (entry): entry is ImplementationPlanVersion => entry.type === 'implementation_plan_ready'
  )
}

export function getLatestImplementationPlanTarget(
  timeline: readonly WorkItemTimelineEntry[]
): ConversationModelTarget | null {
  const request = getCurrentWorkItemTimeline(timeline)
    .toReversed()
    .find((entry) => entry.type === 'implementation_plan_requested' && entry.payload?.target)
  return request?.type === 'implementation_plan_requested' && request.payload
    ? request.payload.target
    : null
}

export function getCurrentImplementationPlanCorrection(
  timeline: readonly WorkItemTimelineEntry[]
): ImplementationPlanCorrection | null {
  const current = getCurrentWorkItemTimeline(timeline)
  const rejectionIndex = current.findLastIndex(
    ({ type }) => type === 'implementation_plan_rejected'
  )
  if (rejectionIndex < 0) return null
  const rejection = current[rejectionIndex]
  const plan = getCurrentImplementationPlanVersions(current.slice(0, rejectionIndex)).at(-1)
  return rejection.type === 'implementation_plan_rejected' &&
    plan?.type === 'implementation_plan_ready'
    ? { previousPlan: plan.payload, rejectionComment: rejection.payload.comment }
    : null
}
