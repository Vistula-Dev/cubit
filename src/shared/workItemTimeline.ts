import { z } from 'zod'
import { checkResultSchema, projectCheckSchema } from './checks.ts'
import { conversationModelTargetSchema, type ConversationModelTarget } from './conversations.ts'
import { difficultyEstimateSchema, type DifficultyEstimate } from './difficultyEstimate.ts'
import { executionLimitsSchema } from './difficultyEstimate.ts'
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
  'planning_requested',
  'planning_started',
  'planning_failed',
  'planning_warning',
  'work_item_created',
  'execution_proposal_requested',
  'execution_proposal_ready',
  'execution_proposal_failed',
  'implementation_plan_requested',
  'implementation_plan_ready',
  'implementation_plan_failed',
  'implementation_plan_accepted',
  'implementation_plan_rejected',
  'git_worktree_created',
  'implementation_started',
  'implementation_accepted',
  'changes_pushed_to_github',
  'pull_request_created',
  'pull_request_moved_to_draft',
  'pull_request_ready_for_review',
  'pull_request_merged',
  'pull_request_closed',
  'task_completed',
  'review_requested',
  'review_started',
  'check_started',
  'review_prepared',
  'checks_started',
  'check_successful',
  'check_failed',
  'checks_complete',
  'implementation_warning',
  'implementation_error',
  'moved_to_draft',
  'moved_to_planning',
  'moved_to_implementing',
  'moved_to_review',
  'moved_to_complete'
] as const

export type WorkItemTimelineEntryType = (typeof workItemTimelineEntryTypes)[number]

export const workItemTimelineEntryCatalog = {
  planning_requested: { label: 'Planning Requested', level: 'decision' },
  planning_started: { label: 'Planning Started', level: 'info' },
  planning_failed: { label: 'Planning Failed', level: 'error' },
  planning_warning: { label: 'Planning Warning', level: 'warning' },
  work_item_created: { label: 'Work Item Created', level: 'fate' },
  execution_proposal_requested: { label: 'Difficulty Estimate Requested', level: 'decision' },
  execution_proposal_ready: { label: 'Difficulty Estimate Ready', level: 'info' },
  execution_proposal_failed: { label: 'Difficulty Estimate Failed', level: 'error' },
  implementation_plan_requested: { label: 'Implementation Plan Requested', level: 'decision' },
  implementation_plan_ready: { label: 'Implementation Plan Ready', level: 'info' },
  implementation_plan_failed: { label: 'Implementation Plan Failed', level: 'error' },
  implementation_plan_accepted: { label: 'Implementation Plan Accepted', level: 'decision' },
  implementation_plan_rejected: { label: 'Implementation Plan Rejected', level: 'decision' },
  git_worktree_created: { label: 'Git Worktree Created', level: 'info' },
  implementation_started: { label: 'Implementation Started', level: 'decision' },
  implementation_accepted: { label: 'Implementation Accepted', level: 'decision' },
  changes_pushed_to_github: { label: 'Changes Pushed to GitHub', level: 'decision' },
  pull_request_created: { label: 'Pull Request Created', level: 'decision' },
  pull_request_moved_to_draft: { label: 'Pull Request Moved to Draft', level: 'info' },
  pull_request_ready_for_review: { label: 'Pull Request Ready for Review', level: 'info' },
  pull_request_merged: { label: 'Pull Request Merged', level: 'decision' },
  pull_request_closed: { label: 'Pull Request Closed', level: 'decision' },
  task_completed: { label: 'Task Completed', level: 'fate' },
  review_requested: { label: 'Review Requested', level: 'decision' },
  review_started: { label: 'Review Started', level: 'info' },
  check_started: { label: 'Check Started', level: 'debug' },
  review_prepared: { label: 'Review Prepared', level: 'decision' },
  checks_started: { label: 'Checks Started', level: 'info' },
  check_successful: { label: 'Check Successful', level: 'debug' },
  check_failed: { label: 'Check Failed', level: 'debug' },
  checks_complete: { label: 'Checks Complete', level: 'info' },
  implementation_warning: { label: 'Implementation Warning', level: 'warning' },
  implementation_error: { label: 'Implementation Error', level: 'error' },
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
      'review_requested',
      'review_started',
      'task_completed',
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
      type: z.literal('checks_started'),
      payload: z.array(projectCheckSchema).optional()
    })
    .strict(),
  z
    .object({ ...baseEntry, type: z.literal('check_started'), payload: projectCheckSchema })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('review_prepared'),
      payload: z
        .object({
          commit: z.string().regex(/^[0-9a-f]{40,64}$/),
          output: z.string().max(1_000_000)
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('changes_pushed_to_github'),
      payload: z
        .object({
          repositoryId: z.number().int().positive(),
          branch: z.string().min(1),
          commit: z.string().regex(/^[0-9a-f]{40,64}$/)
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.enum([
        'pull_request_created',
        'pull_request_moved_to_draft',
        'pull_request_ready_for_review',
        'pull_request_merged',
        'pull_request_closed'
      ]),
      payload: z
        .object({
          repositoryId: z.number().int().positive(),
          number: z.number().int().positive(),
          state: z.enum(['open', 'closed', 'merged']),
          draft: z.boolean()
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('planning_requested'),
      payload: z
        .object({
          estimateTarget: conversationModelTargetSchema,
          planningTarget: conversationModelTargetSchema
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('planning_started'),
      payload: difficultyEstimateSchema
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.enum(['planning_failed', 'planning_warning']),
      payload: z
        .object({
          message: z.string().min(1).max(300),
          methodError: z.boolean().optional()
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_plan_accepted'),
      payload: z
        .object({
          content: implementationPlanSchema,
          proposalId: z.string().min(1),
          version: z.number().int().positive()
        })
        .strict()
        .optional()
    })
    .strict(),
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
      payload: difficultyEstimateSchema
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
      conversationTurnId: z.uuid().optional(),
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
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('git_worktree_created'),
      payload: z
        .object({
          repositoryPath: z.string().min(1).max(4096),
          branch: z.string().min(1).max(4096),
          baseCommit: z.string().regex(/^[0-9a-f]{40,64}$/)
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_started'),
      payload: z
        .object({ target: conversationModelTargetSchema, executionLimits: executionLimitsSchema })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('implementation_accepted'),
      payload: z
        .object({
          output: z.string().max(1_000_000),
          commit: z.string().regex(/^[0-9a-f]{40,64}$/),
          message: z.string().min(1).max(10_000)
        })
        .strict()
        .optional()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.enum(['check_successful', 'check_failed']),
      payload: checkResultSchema
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.literal('checks_complete'),
      payload: z
        .object({
          successful: z.number().int().nonnegative(),
          failed: z.number().int().nonnegative(),
          cancelled: z.number().int().nonnegative()
        })
        .strict()
    })
    .strict(),
  z
    .object({
      ...baseEntry,
      type: z.enum(['implementation_warning', 'implementation_error']),
      payload: z
        .object({
          message: z.string().min(1).max(1_000_000),
          terminal: z.boolean().default(false)
        })
        .strict()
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

export function getCurrentDifficultyEstimate(
  timeline: readonly WorkItemTimelineEntry[]
): DifficultyEstimate | null {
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

type DeliveredCommitEntry = Extract<
  WorkItemTimelineEntry,
  { type: 'review_prepared' | 'implementation_accepted' }
>

export function getCompletedWorkItemCommit(
  timeline: readonly WorkItemTimelineEntry[]
): string | undefined {
  const current = getCurrentWorkItemTimeline(timeline)
  const completion = current.findLastIndex((entry) => entry.type === 'task_completed')
  if (completion < 0) return undefined
  const recorded = current
    .slice(0, completion)
    .findLast(
      (entry): entry is DeliveredCommitEntry =>
        entry.type === 'review_prepared' || entry.type === 'implementation_accepted'
    )
  return recorded?.payload?.commit
}
