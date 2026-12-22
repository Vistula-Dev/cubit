import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { z } from 'zod'
import { executionInputSchema } from './executionInput.ts'
import {
  attachmentMaxFileBytes,
  attachmentMaxFiles,
  attachmentMaxImageBytes,
  modelCapabilitiesSchema
} from './attachmentPolicy.ts'
import { activityStatusSchema, conversationModelTargetSchema, runSchema } from './runs.ts'
import { implementationPlanSchema } from './implementationPlan.ts'
import {
  installedSkillSchema,
  skillMethodSchema,
  skillPresetSchema,
  skillPresetNameSchema,
  skillSlotSchema,
  skillCompatibilitySchema
} from './skillMethods.ts'

const id = z.uuid()
const prompt = z.string().trim().min(1).max(100_000)
const timestamp = z.iso.datetime()
export const conversationTextMax = 1_000_000

export const conversationMessageSchema = z
  .object({
    id,
    role: z.enum(['user', 'assistant']),
    content: z.string().max(conversationTextMax),
    createdAt: timestamp
  })
  .strict()
export type ConversationMessage = z.infer<typeof conversationMessageSchema>

export const conversationActivityTitleMax = 500
export const conversationActivitySchema = z
  .object({
    id,
    providerItemId: z.string().max(200).nullable(),
    type: z.enum([
      'command',
      'fileChange',
      'tool',
      'permission',
      'userInput',
      'failure',
      'reasoning'
    ]),
    status: activityStatusSchema,
    title: z.string().min(1).max(conversationActivityTitleMax),
    detail: z.string().max(conversationTextMax),
    exitCode: z.number().int().nullable().optional(),
    createdAt: timestamp,
    updatedAt: timestamp
  })
  .strict()
export type ConversationActivity = z.infer<typeof conversationActivitySchema>
export const permissionDecisionSchema = z.enum(['allowOnce', 'allowForRun', 'deny'])
export type PermissionDecision = z.infer<typeof permissionDecisionSchema>
export const conversationPermissionSchema = z.enum([
  'restricted',
  'alwaysAsk',
  'allowSafe',
  'allowAll'
])
export type ConversationPermission = z.infer<typeof conversationPermissionSchema>
export const conversationAttachmentSchema = z
  .object({
    name: z.string().min(1).max(255),
    mimeType: z.string().max(100),
    data: z
      .base64()
      .min(1)
      .max(4 * Math.ceil(attachmentMaxFileBytes / 3))
  })
  .strict()
  .refine(
    ({ mimeType, data }) =>
      (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0) <=
      (mimeType.startsWith('image/') ? attachmentMaxImageBytes : attachmentMaxFileBytes),
    { message: 'Attachment exceeds the file size limit.', path: ['data'] }
  )
export type ConversationAttachment = z.infer<typeof conversationAttachmentSchema>
export const conversationCitationSchema = z
  .object({
    refId: z.string().min(1).max(200),
    title: z.string().min(1).max(1000),
    url: z
      .string()
      .url()
      .max(4096)
      .refine((value) => /^https?:\/\//i.test(value))
  })
  .strict()
export type ConversationCitation = z.infer<typeof conversationCitationSchema>
const sendOptions = {
  permission: conversationPermissionSchema.optional(),
  branch: z.string().min(1).max(4096).optional(),
  confirmUnownedBranch: z.boolean().optional(),
  attachments: z.array(conversationAttachmentSchema).max(attachmentMaxFiles).optional()
}

export const conversationTurnRecordSchema = z
  .object({
    id,
    messages: z.array(conversationMessageSchema).max(10_000),
    citations: z.array(conversationCitationSchema).max(1000).optional(),
    activities: z.array(conversationActivitySchema).max(10_000).default([]),
    promptOrigin: z.enum(['user', 'injected']).default('user'),
    attachmentNames: z.array(z.string().min(1).max(255)).default([]),
    attachmentMimeTypes: z.array(z.string().max(100)).default([]),
    status: z.enum(['starting', 'active', 'completed', 'interrupted', 'failed']),
    error: z.string().max(300).nullable(),
    diff: z.string().max(10_000_000).optional(),
    implementationPlan: implementationPlanSchema.optional(),
    method: skillMethodSchema.optional(),
    executionInput: executionInputSchema.optional(),
    createdAt: timestamp,
    updatedAt: timestamp,
    runId: id.nullable().default(null)
  })
  .strict()
export type ConversationTurnRecord = z.infer<typeof conversationTurnRecordSchema>

export const conversationTurnSchema = conversationTurnRecordSchema
  .extend({
    prompt: z.string().max(conversationTextMax),
    assistantText: z.string().max(conversationTextMax)
  })
  .strict()
export type ConversationTurn = z.infer<typeof conversationTurnSchema>

export function isConversationTurnActive(turn?: Pick<ConversationTurn, 'status'>): boolean {
  return turn?.status === 'starting' || turn?.status === 'active'
}

export function conversationTitleFromPrompt(value: string): string {
  const title = value.trim().replace(/\s+/g, ' ')
  return title.length > 80 ? `${title.slice(0, 77)}…` : title
}

export const conversationProviderStateSchema = z
  .object({ threadId: z.string().max(200).nullable(), turnId: z.string().max(200).nullable() })
  .strict()
export type ConversationProviderState = z.infer<typeof conversationProviderStateSchema>

export type ConversationModelTarget = z.infer<typeof conversationModelTargetSchema>

export const availableModelTargetSchema = conversationModelTargetSchema
  .omit({ effort: true })
  .extend({
    name: z.string().min(1).max(200),
    efforts: z.array(z.string().min(1).max(100)).max(100).nullable(),
    defaultEffort: z.string().min(1).max(100).nullable(),
    capabilities: modelCapabilitiesSchema.optional()
  })
  .strict()
export type AvailableModelTarget = z.infer<typeof availableModelTargetSchema>

export const conversationSkillSchema = installedSkillSchema
export type ConversationSkill = z.infer<typeof conversationSkillSchema>

export const conversationRecordSchema = z
  .object({
    id,
    projectId: id.nullable(),
    sourceIdeaId: id.optional(),
    title: z.string().min(1).max(200),
    titleIsCustom: z.boolean(),
    turns: z.array(conversationTurnRecordSchema).max(10_000),
    selectedTurnId: id.nullable(),
    status: z.enum(['idle', 'starting', 'active', 'completed', 'interrupted', 'failed']),
    error: z.string().max(300).nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
    provider: conversationProviderStateSchema,
    target: conversationModelTargetSchema.nullable().default(null),
    workItemId: id.nullable().default(null),
    purpose: z.enum(['general', 'planning', 'implementation', 'review']).default('general')
  })
  .strict()
export type ConversationRecord = z.infer<typeof conversationRecordSchema>

export const conversationSchema = conversationRecordSchema
  .extend({
    turns: z.array(conversationTurnSchema).max(10_000),
    implementationRun: runSchema.nullable().optional(),
    reviewRun: runSchema.nullable().optional(),
    methodRestartAvailable: z.boolean().optional()
  })
  .strict()
export type Conversation = z.infer<typeof conversationSchema>

export const conversationRequestSchema = z.union([
  z
    .object({
      action: z.literal('selectPreset'),
      projectId: id,
      target: conversationModelTargetSchema.optional(),
      name: skillPresetNameSchema,
      revision: z.number().int().nonnegative()
    })
    .strict(),
  z
    .object({
      action: z.literal('readPreset'),
      projectId: id,
      target: conversationModelTargetSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('selectPresetSkill'),
      projectId: id,
      target: conversationModelTargetSchema.optional(),
      slot: skillSlotSchema,
      skillId: z.string().regex(/^[a-f0-9]{64}$/),
      revision: z.number().int().nonnegative()
    })
    .strict(),
  z
    .object({ action: z.literal('listSkills') })
    .strict()
    .and(
      z.union([
        z.object({ projectId: id, target: conversationModelTargetSchema.optional() }).strict(),
        z.object({ conversationId: id }).strict()
      ])
    ),
  z
    .object({ action: z.literal('read') })
    .strict()
    .and(
      z.union([z.object({ projectId: id }).strict(), z.object({ conversationId: id }).strict()])
    ),
  z.object({ action: z.literal('list'), projectId: id.optional() }).strict(),
  z
    .object({
      action: z.literal('rename'),
      conversationId: id,
      title: z.string().trim().min(1).max(200)
    })
    .strict(),
  z.object({ action: z.literal('delete'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('readAttachment'),
      conversationId: id,
      turnId: id,
      index: z.number().int().min(0)
    })
    .strict(),
  z
    .object({ action: z.literal('send') })
    .strict()
    .and(
      z.union([
        z
          .object({
            projectId: id,
            prompt,
            target: conversationModelTargetSchema.optional(),
            ...sendOptions
          })
          .strict(),
        z
          .object({
            conversationId: id,
            prompt,
            ...sendOptions
          })
          .strict()
      ])
    ),
  z.object({ action: z.literal('stop'), conversationId: id }).strict(),
  z.object({ action: z.literal('gitContext'), projectId: id, workItemId: id.nullable() }).strict(),
  z.object({ action: z.literal('resumeImplementation'), conversationId: id }).strict(),
  z.object({ action: z.literal('restartMethod'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('finishImplementation'),
      conversationId: id,
      target: conversationModelTargetSchema.optional()
    })
    .strict(),
  z.object({ action: z.literal('prepareReview'), conversationId: id }).strict(),
  z.object({ action: z.literal('completeReview'), conversationId: id }).strict(),
  z.object({ action: z.literal('retryReview'), conversationId: id }).strict(),
  z.object({ action: z.literal('generateReviewChanges'), conversationId: id }).strict(),
  z.object({ action: z.literal('applyReviewChanges'), conversationId: id, prompt }).strict(),
  z.object({ action: z.literal('implementationChanges'), conversationId: id }).strict(),
  z.object({ action: z.literal('promote'), conversationId: id, turnId: id }).strict(),
  z.object({ action: z.literal('bindWorkItem'), workItemId: id }).strict(),
  z
    .object({
      action: z.literal('acceptPlanning'),
      conversationId: id,
      proposalId: z.string().min(1).max(200),
      target: conversationModelTargetSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('startPlanning'),
      workItemId: id,
      estimateTarget: conversationModelTargetSchema,
      planningTarget: conversationModelTargetSchema
    })
    .strict(),
  z
    .object({
      action: z.literal('respondToPermission'),
      conversationId: id,
      activityId: id,
      decision: permissionDecisionSchema
    })
    .strict(),
  z
    .object({
      action: z.literal('respondToElicitation'),
      conversationId: id,
      activityId: id,
      response: z.union([
        z.object({ action: z.literal('decline') }).strict(),
        z
          .object({
            action: z.literal('accept'),
            content: z
              .record(
                z.string().min(1).max(200),
                z.union([z.string().max(10_000), z.number().finite(), z.boolean(), z.null()])
              )
              .refine((value) => Object.keys(value).length <= 100)
          })
          .strict()
      ])
    })
    .strict(),
  z
    .object({
      action: z.literal('selectTarget'),
      conversationId: id,
      target: conversationModelTargetSchema
    })
    .strict()
])
export type ConversationRequest = z.infer<typeof conversationRequestSchema>

export const conversationGitContextSchema = z.object({
  worktree: z.string(),
  worktreeLabel: z.string(),
  currentBranch: z.string(),
  primaryBranch: z.string(),
  branches: z.array(z.object({ name: z.string(), owned: z.boolean() }))
})
export type ConversationGitContext = z.infer<typeof conversationGitContextSchema>

const skillPresetReply = {
  preset: skillPresetSchema,
  /** Whether the Project saved this preset, rather than being offered the default one. */
  presetConfigured: z.boolean(),
  compatibility: z.array(skillCompatibilitySchema)
}
const openConversation = { conversation: conversationSchema }
const conversationReplies = {
  success: {},
  failure: {},
  actions: {
    list: { conversations: z.array(conversationSchema) },
    listSkills: { skills: z.array(conversationSkillSchema) },
    readPreset: skillPresetReply,
    selectPreset: skillPresetReply,
    selectPresetSkill: skillPresetReply,
    readAttachment: { attachment: conversationAttachmentSchema },
    gitContext: { gitContext: conversationGitContextSchema },
    acceptPlanning: { ...openConversation, implementationTargetRequired: z.boolean() },
    implementationChanges: { diff: z.string().max(10_000_000), hasChanges: z.boolean() },
    generateReviewChanges: { implementationChangePrompt: prompt },
    read: { conversation: conversationSchema.nullable() },
    startPlanning: openConversation,
    bindWorkItem: openConversation,
    promote: openConversation,
    resumeImplementation: openConversation,
    finishImplementation: openConversation,
    applyReviewChanges: openConversation,
    prepareReview: openConversation,
    completeReview: openConversation,
    retryReview: openConversation,
    restartMethod: openConversation,
    send: openConversation,
    rename: openConversation,
    respondToPermission: openConversation,
    respondToElicitation: openConversation,
    selectTarget: openConversation,
    stop: openConversation
  }
} satisfies ReplyContract
export type ConversationAction = ConversationRequest['action']
export type ConversationReply<Action extends ConversationAction = ConversationAction> = ActionReply<
  typeof conversationReplies,
  Action
>
/** The answer to every request that opens or changes one Conversation. */
export type OpenConversationReply = ConversationReply<'send'>
export function conversationReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof conversationReplies, Request['action']>> {
  return replySchemaFor(conversationReplies, request)
}

export const conversationEventSchema = z.object({ conversation: conversationSchema }).strict()
export type ConversationEvent = z.infer<typeof conversationEventSchema>

export const conversationSkillsEventSchema = z
  .object({
    /** The Project or Conversation that uses these skills. */
    scopeId: id,
    skills: z.array(conversationSkillSchema),
    target: conversationModelTargetSchema.nullable()
  })
  .strict()
export type ConversationSkillsEvent = z.infer<typeof conversationSkillsEventSchema>

export interface ConversationAPI {
  request: <Request extends ConversationRequest>(
    request: Request
  ) => Promise<ConversationReply<Request['action']>>
  onEvent: (listener: (event: ConversationEvent) => void) => () => void
  onSkills: (listener: (event: ConversationSkillsEvent) => void) => () => void
}
