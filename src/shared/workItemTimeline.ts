import { z } from 'zod'
import { executionProposalSchema } from './executionProposal.ts'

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
