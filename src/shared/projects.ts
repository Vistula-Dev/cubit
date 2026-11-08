import { z } from 'zod'
import { repositoryNameSchema } from './repositoryCreation.ts'
import { executionInputSchema } from './executionInput.ts'
import { projectCheckSchema } from './checks.ts'
import { workItemLifecycleStates } from './workItemLifecycle.ts'
import { workItemTimelineEntrySchema } from './workItemTimeline.ts'
import { implementationRunSchema } from './implementationRuns.ts'
import { skillPresetSchema } from './skillMethods.ts'
import { externalTaskSchema, taskSourceBindingSchema } from './taskSources.ts'
import { publicationOutcomeSchema } from './integrations/clickup/publication.ts'

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(100_000),
    color: z.string().min(1).max(200),
    repositoryLocation: z.string().min(1).max(4096),
    commitInstructions: z.string().max(100_000).default(''),
    checks: z.array(projectCheckSchema).max(100).default([]),
    standardsFiles: z.array(z.string().trim().min(1).max(4096)).max(1000).optional(),
    skillPreset: skillPresetSchema.optional(),
    taskSource: taskSourceBindingSchema
      .refine(({ vendor }) => vendor === 'clickup')
      .nullable()
      .optional(),
    githubIssuesSource: taskSourceBindingSchema
      .refine(({ vendor }) => vendor === 'github')
      .nullable()
      .optional()
  })
  .strict()
export type ProjectData = z.infer<typeof projectSchema>

export const planningStageResultSchema = z
  .object({ content: z.string().max(1_000_000), acceptedAt: z.iso.datetime().nullable() })
  .strict()
export type PlanningStageResult = z.infer<typeof planningStageResultSchema>

export const conversationPromotionSchema = z
  .object({
    sourceConversationId: z.uuid(),
    sourceObjectiveMessageId: z.uuid(),
    sourceDesignMessageId: z.uuid(),
    dirtyFiles: z.array(z.string().max(4096)).max(10_000),
    planningResult: planningStageResultSchema
  })
  .strict()
export type ConversationPromotion = z.infer<typeof conversationPromotionSchema>

export const workItemWorkspaceSchema = z
  .object({
    baseCommit: z.string().regex(/^[0-9a-f]{40,64}$/),
    sourceBranch: z.string().min(1).optional(),
    branch: z.string().min(1),
    approvedBranches: z.array(z.string().min(1)).optional()
  })
  .strict()
export type WorkItemWorkspace = z.infer<typeof workItemWorkspaceSchema>

export const workItemSchema = z
  .object({
    id: z.uuid(),
    sourceSpecification: z.object({ ideaId: z.uuid(), revisionId: z.uuid() }).strict().optional(),
    executionInput: executionInputSchema.optional(),
    projectId: z.uuid(),
    name: z.string().trim().min(1).max(200),
    description: z.string().max(100_000),
    assistanceMode: z.boolean(),
    ordering: z.number().int().nonnegative(),
    timeline: z.array(workItemTimelineEntrySchema).min(1),
    promotion: conversationPromotionSchema.nullable().default(null),
    manualPlanningResult: planningStageResultSchema.nullable().default(null),
    workspace: workItemWorkspaceSchema.nullable().default(null),
    implementationRuns: z.array(implementationRunSchema).default([]),
    reviewRuns: z.array(implementationRunSchema).default([]),
    externalTask: externalTaskSchema.optional(),
    taskSourceHistory: z.array(externalTaskSchema).optional(),
    clickUpPublication: publicationOutcomeSchema.optional(),
    githubIssuePublication: publicationOutcomeSchema.optional()
  })
  .strict()
export type WorkItemData = z.infer<typeof workItemSchema>

const projectFields = projectSchema.omit({
  id: true,
  repositoryLocation: true,
  skillPreset: true,
  taskSource: true,
  githubIssuesSource: true
})
const workItemFields = workItemSchema.omit({
  sourceSpecification: true,
  executionInput: true,
  id: true,
  projectId: true,
  ordering: true,
  timeline: true,
  promotion: true,
  manualPlanningResult: true,
  workspace: true,
  implementationRuns: true,
  reviewRuns: true,
  externalTask: true,
  taskSourceHistory: true,
  clickUpPublication: true,
  githubIssuePublication: true
})
const stateReply = {
  projects: z.array(projectSchema),
  workItems: z.array(workItemSchema)
}

export const workItemStartingStates = [
  'draft',
  'planning',
  'implementing',
  'review',
  'completed'
] as const

export const projectRequestSchema = z.discriminatedUnion('action', [
  projectSchema
    .omit({
      id: true,
      checks: true,
      standardsFiles: true,
      skillPreset: true,
      commitInstructions: true,
      taskSource: true,
      githubIssuesSource: true
    })
    .extend({ action: z.literal('create'), newRepositoryName: repositoryNameSchema.optional() })
    .strict(),
  projectFields.extend({ action: z.literal('edit'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('delete'), projectId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('createWorkItem'),
      projectId: z.uuid(),
      lifecycleState: z.enum(workItemStartingStates).default('draft')
    })
    .extend(workItemFields.shape)
    .strict(),
  z
    .object({ action: z.literal('editWorkItem'), workItemId: z.uuid() })
    .extend(workItemFields.shape)
    .strict(),
  z.object({ action: z.literal('deleteWorkItem'), workItemId: z.uuid() }).strict(),
  z.object({ action: z.literal('resetWorkItem'), workItemId: z.uuid() }).strict(),
  z.object({ action: z.literal('acceptImplementationPlan'), workItemId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('rejectImplementationPlan'),
      workItemId: z.uuid(),
      comment: z.string().trim().min(1).max(100_000)
    })
    .strict(),
  z
    .object({
      action: z.literal('moveWorkItem'),
      workItemId: z.uuid(),
      lifecycleState: z.enum(workItemLifecycleStates),
      itemOrder: z.object({}).catchall(z.array(z.uuid()).max(10_000))
    })
    .strict(),
  z.object({ action: z.literal('state') }).strict()
])
export type CreateWorkItemRequest = Extract<ProjectRequest, { action: 'createWorkItem' }>

export type ProjectRequest = z.infer<typeof projectRequestSchema>

export const projectReplySchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      project: projectSchema.nullable().optional(),
      ...stateReply
    })
    .strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1).max(300) }).strict()
])
export type ProjectReply = z.infer<typeof projectReplySchema>

export interface ProjectAPI {
  request: (request: ProjectRequest) => Promise<ProjectReply>
  selectRepository: () => Promise<string | null>
}
