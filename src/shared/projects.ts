import { projectOverridesSchema, setOverrideSchema } from './projectOverrides.ts'
import { z } from 'zod'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { repositoryNameSchema } from './repositoryCreation.ts'
import { executionInputSchema } from './ideas/executionInput.ts'
import { projectCheckSchema } from './workItems/checks.ts'
import { workItemLifecycleStates } from './workItems/workItemLifecycle.ts'
import { workItemTimelineEntrySchema } from './workItems/workItemTimeline.ts'
import { runSchema } from './workItems/runs.ts'
import { skillPresetSchema } from './skillMethods.ts'
import {
  externalTaskSchema,
  taskSourceBindingSchema
} from './integrations/taskSources/externalTask.ts'
import { publicationOutcomeSchema } from './integrations/taskSources/publication.ts'

export const projectNameMaxLength = 200

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(projectNameMaxLength),
    description: z.string().max(100_000),
    color: z.string().min(1).max(200),
    repositoryLocation: z.string().min(1).max(4096),
    overrides: projectOverridesSchema.default({}),
    delivery: z.enum(['local', 'github']).optional(),
    commitInstructions: z.string().max(100_000).default(''),
    branchInstructions: z.string().max(100_000).default(''),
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
export type Project = z.infer<typeof projectSchema>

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
    archivedAt: z.iso.datetime().optional(),
    ordering: z.number().int().nonnegative(),
    timeline: z.array(workItemTimelineEntrySchema).min(1),
    promotion: conversationPromotionSchema.nullable().default(null),
    manualPlanningResult: planningStageResultSchema.nullable().default(null),
    workspace: workItemWorkspaceSchema.nullable().default(null),
    implementationRuns: z.array(runSchema).default([]),
    reviewRuns: z.array(runSchema).default([]),
    externalTask: externalTaskSchema.optional(),
    taskSourceHistory: z.array(externalTaskSchema).optional(),
    clickUpPublication: publicationOutcomeSchema.optional(),
    githubIssuePublication: publicationOutcomeSchema.optional()
  })
  .strict()
export type WorkItemData = z.infer<typeof workItemSchema>

/** How to go on when the folder of a new repository already exists. */
export const repositoryRecoverySchema = z.enum(['use', 'initialize'])
export type RepositoryRecovery = z.infer<typeof repositoryRecoverySchema>

/** Whether agents can start from a Project's repository: they need a commit on its branch. */
export const repositoryStateSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready') }).strict(),
  z.object({ status: z.literal('unreachable'), reason: z.string() }).strict(),
  z
    .object({
      status: z.literal('noCommit'),
      folder: z.string(),
      branch: z.string(),
      /** The files that are not ignored, or null when they could not be listed. */
      files: z.array(z.string()).nullable()
    })
    .strict()
])
export type RepositoryState = z.infer<typeof repositoryStateSchema>
export type RepositoryWithoutCommit = Extract<RepositoryState, { status: 'noCommit' }>

const { commitInstructions, branchInstructions, checks } = projectSchema.shape
const projectChangesSchema = projectSchema
  .omit({
    id: true,
    repositoryLocation: true,
    overrides: true,
    skillPreset: true,
    taskSource: true,
    githubIssuesSource: true
  })
  // An omitted field stays as it is, so it must not take its default.
  .extend({
    commitInstructions: commitInstructions.unwrap(),
    branchInstructions: branchInstructions.unwrap(),
    checks: checks.unwrap()
  })
  .partial()
export type ProjectChanges = z.infer<typeof projectChangesSchema>
const workItemFields = workItemSchema.omit({
  sourceSpecification: true,
  executionInput: true,
  id: true,
  projectId: true,
  archivedAt: true,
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
const workItemChangesSchema = workItemFields.partial()
export type WorkItemChanges = z.infer<typeof workItemChangesSchema>

export const projectRequestSchema = z.discriminatedUnion('action', [
  setOverrideSchema,
  projectSchema
    .omit({
      id: true,
      checks: true,
      standardsFiles: true,
      overrides: true,
      skillPreset: true,
      commitInstructions: true,
      branchInstructions: true,
      taskSource: true,
      githubIssuesSource: true
    })
    .extend({
      action: z.literal('create'),
      newRepositoryName: repositoryNameSchema.optional(),
      recovery: repositoryRecoverySchema.optional()
    })
    .strict(),
  projectChangesSchema
    .extend({
      action: z.literal('edit'),
      projectId: z.uuid(),
      /** The saved value from which the draft of each changed field started. */
      base: projectChangesSchema
    })
    .strict(),
  z.object({ action: z.literal('delete'), projectId: z.uuid() }).strict(),
  z.object({ action: z.literal('repositoryState'), projectId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('makeFirstCommit'),
      projectId: z.uuid(),
      message: z.string().trim().min(1).max(10_000),
      /** The listed files to include. Without any the commit is empty. */
      files: z.array(z.string())
    })
    .strict(),
  z
    .object({
      action: z.literal('createWorkItem'),
      projectId: z.uuid(),
      lifecycleState: z.enum(workItemLifecycleStates).default('draft')
    })
    .extend(workItemFields.shape)
    .strict(),
  workItemChangesSchema
    .extend({
      action: z.literal('editWorkItem'),
      workItemId: z.uuid(),
      /** The saved value from which the draft of each changed field started. */
      base: workItemChangesSchema
    })
    .strict(),
  z.object({ action: z.literal('archiveWorkItem'), workItemId: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('restoreWorkItem'),
      workItemId: z.uuid(),
      undo: z.boolean().optional()
    })
    .strict(),
  z.object({ action: z.literal('deleteWorkItem'), workItemId: z.uuid() }).strict(),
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
export type CreateProjectRequest = Extract<ProjectRequest, { action: 'create' }>
export type CreateWorkItemRequest = Extract<ProjectRequest, { action: 'createWorkItem' }>

export type ProjectRequest = z.infer<typeof projectRequestSchema>

const projectReplies = {
  success: {},
  failure: {
    recovery: repositoryRecoverySchema.optional(),
    /** `conflict` names the edited fields that were saved with other values in the meantime. */
    conflict: z.array(z.string()).optional()
  },
  actions: {
    state: { projects: z.array(projectSchema), workItems: z.array(workItemSchema) },
    create: { project: projectSchema },
    edit: { project: projectSchema },
    repositoryState: { repository: repositoryStateSchema },
    /** `created` is false when the repository already had a commit. */
    makeFirstCommit: { created: z.boolean() }
  }
} satisfies ReplyContract
export type ProjectReply<Action extends ProjectRequest['action'] = ProjectRequest['action']> =
  ActionReply<typeof projectReplies, Action>
export function projectReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof projectReplies, Request['action']>> {
  return replySchemaFor(projectReplies, request)
}

export interface ProjectAPI {
  request: <Request extends ProjectRequest>(
    request: Request
  ) => Promise<ProjectReply<Request['action']>>
  selectRepository: () => Promise<string | null>
  onChanged: (listener: (reply: ProjectReply<'state'>) => void) => () => void
}
