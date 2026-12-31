import { turnTimingSchema } from './turnTiming.ts'
import { conversationModelTargetSchema } from './modelTargets.ts'
import { replySchemaFor, type ActionReply, type ReplyContract } from './actionReply.ts'
import { z } from 'zod'
import { changeSetSchema, changeStatusSchema } from './workItems/changeSet.ts'
import { executionInputSchema } from './ideas/executionInput.ts'
import { researchBaselineSchema } from './ideas/researchBaseline.ts'
import {
  attachmentMaxFileBytes,
  attachmentMaxFiles,
  attachmentMaxImageBytes
} from './attachmentPolicy.ts'
import {
  permissionDecisionSchema,
  permissionOperationSchema,
  type PermissionDecision,
  type PermissionOperation
} from './permissionOperation.ts'
import { contextChipMaxCount, contextChipSchema } from './contextChips.ts'
import { activityStatusSchema, runSchema } from './workItems/runs.ts'
import { savedVersionSchema } from './workItems/savedVersions.ts'
import { implementationPlanSchema } from './workItems/implementationPlan.ts'
import {
  installedSkillSchema,
  skillMethodSchema,
  skillFilesSchema,
  capturedSkillSchema,
  skillPresetSchema,
  skillPresetNameSchema,
  skillSlotSchema,
  skillCompatibilitySchema
} from './skillMethods.ts'
import { providerIdSchema } from './providers.ts'
import { retryActionModeSchema, retrySummarySchema } from './retrySummary.ts'

const id = z.uuid()
const prompt = z.string().trim().min(1).max(100_000)
const timestamp = z.iso.datetime()
export const conversationTextMax = 1_000_000

export const conversationMessageSchema = z
  .object({
    id,
    role: z.enum(['user', 'assistant']),
    content: z.string().max(conversationTextMax),
    context: z.array(contextChipSchema).max(contextChipMaxCount).optional(),
    /** Only on a message that joined a running Turn. The Turn holds those of its first message. */
    attachmentNames: z.array(z.string().min(1).max(255)).optional(),
    attachmentMimeTypes: z.array(z.string().max(100)).optional(),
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
    permissionOperation: permissionOperationSchema.optional(),
    permissionDecision: permissionDecisionSchema.optional(),
    createdAt: timestamp,
    updatedAt: timestamp
  })
  .strict()
export type ConversationActivity = z.infer<typeof conversationActivitySchema>
export {
  permissionDecisionSchema,
  permissionOperationSchema,
  type PermissionDecision,
  type PermissionOperation
}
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
      .url()
      .max(4096)
      .refine((value) => /^https?:\/\//i.test(value))
  })
  .strict()
export type ConversationCitation = z.infer<typeof conversationCitationSchema>
export const queuedMessageHoldReasonSchema = z.enum([
  'stopped',
  'failed',
  'restarted',
  'branchChanged',
  'checkoutChanged',
  'accessChanged',
  'implementationAccepted',
  'runCapacity'
])
export type QueuedMessageHoldReason = z.infer<typeof queuedMessageHoldReasonSchema>
export const queuedMessagesMax = 100
export const queuedMessageHoldDetailMax = 300
export const queueHoldMessages = {
  stopped: 'Queue held after Stop.',
  failed: 'Queue held after Turn failed.',
  restarted: 'Queue held after Cubit restarted.',
  implementationAccepted: 'Implementation was accepted. Confirm before reopening it.',
  runCapacity: 'All Run slots are in use by other work. Resume when a slot is free.'
} as const
export const queuedMessageRecordSchema = z
  .object({
    id,
    prompt,
    attachmentNames: z.array(z.string().min(1).max(255)).default([]),
    attachmentMimeTypes: z.array(z.string().max(100)).default([]),
    permission: conversationPermissionSchema,
    branch: z.string().min(1).max(4096).nullable().default(null),
    checkoutBranch: z.string().min(1).max(4096).nullable().default(null),
    confirmUnownedBranch: z.boolean().default(false),
    checkout: z.string().min(1).max(4096).nullable().default(null),
    holdReason: queuedMessageHoldReasonSchema.nullable().default(null),
    holdDetail: z.string().max(queuedMessageHoldDetailMax).nullable().default(null),
    /** The provider that could not add this message to the Turn that was running. */
    steerRefusedBy: providerIdSchema.optional(),
    context: z.array(contextChipSchema).max(contextChipMaxCount).optional(),
    createdAt: timestamp
  })
  .strict()
export type QueuedMessage = z.infer<typeof queuedMessageRecordSchema>
const turnOptions = {
  permission: conversationPermissionSchema.optional(),
  branch: z.string().min(1).max(4096).optional(),
  confirmUnownedBranch: z.boolean().optional(),
  /** The branch that the sender saw checked out, empty for none. A Turn that writes asks if it changed. */
  checkoutBranch: z.string().max(4096).optional()
}
const sendOptions = {
  ...turnOptions,
  attachments: z.array(conversationAttachmentSchema).max(attachmentMaxFiles).optional(),
  context: z.array(contextChipSchema).max(contextChipMaxCount).optional()
}

/** What ended a Turn that did not finish. A crash is an unexpected end of Cubit itself. */
export const turnEndSchema = z.enum(['user', 'quit', 'restart', 'timeLimit', 'crash'])
export type TurnEnd = z.infer<typeof turnEndSchema>

export const conversationTurnRecordSchema = z
  .object({
    id,
    messages: z.array(conversationMessageSchema).max(10_000),
    citations: z.array(conversationCitationSchema).max(1000).optional(),
    activities: z.array(conversationActivitySchema).max(10_000).default([]),
    retryOf: id.optional(),
    notStarted: z.literal(true).optional(),
    promptOrigin: z.enum(['user', 'injected']).default('user'),
    permission: conversationPermissionSchema.optional(),
    attachmentNames: z.array(z.string().min(1).max(255)).default([]),
    attachmentMimeTypes: z.array(z.string().max(100)).default([]),
    status: z.enum(['starting', 'active', 'completed', 'interrupted', 'failed']),
    error: z.string().max(300).nullable(),
    /** Missing for a Turn that finished or failed by itself. */
    endedBy: turnEndSchema.optional(),
    /** Empty if no files changed, and missing while that is unknown. */
    diff: z.string().max(10_000_000).optional(),
    implementationPlan: implementationPlanSchema.optional(),
    method: skillMethodSchema.optional(),
    executionInput: executionInputSchema.optional(),
    /** Only for the Turns of an Idea. Null if the Idea had no Project, so no repository was read. */
    researchBaseline: researchBaselineSchema.nullable().optional(),
    createdAt: timestamp,
    updatedAt: timestamp,
    timing: turnTimingSchema.optional(),
    runId: id.nullable().default(null),
    /** Set on a Turn that began a new context. A new session must not learn of earlier Turns. */
    startsContext: z.boolean().optional(),
    excludedFromContinuation: z.boolean().optional()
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

export const conversationEarlierAttemptRecordSchema = z
  .object({
    id,
    createdAt: timestamp,
    afterTurnId: id.nullable(),
    /** The saved version that held the files when these Turns were moved. */
    version: z.number().int().positive().optional(),
    turns: z.array(conversationTurnRecordSchema).min(1).max(10_000)
  })
  .strict()
export type ConversationEarlierAttemptRecord = z.infer<
  typeof conversationEarlierAttemptRecordSchema
>

export const conversationEarlierAttemptSchema = conversationEarlierAttemptRecordSchema
  .extend({
    turns: z.array(conversationTurnSchema).min(1).max(10_000)
  })
  .strict()
export type ConversationEarlierAttempt = z.infer<typeof conversationEarlierAttemptSchema>

export function isConversationTurnActive(turn?: Pick<ConversationTurn, 'status'>): boolean {
  return turn?.status === 'starting' || turn?.status === 'active'
}

/** The messages that the user added while the Turn was running. */
export function steeredMessages({
  messages
}: Pick<ConversationTurnRecord, 'messages'>): ConversationMessage[] {
  return messages.filter(({ role }) => role === 'user').slice(1)
}

export function conversationTitleFromPrompt(value: string): string {
  const title = value.trim().replace(/\s+/g, ' ')
  return title.length > 80 ? `${title.slice(0, 77)}…` : title
}

export const conversationProviderStateSchema = z
  .object({
    threadId: z.string().max(200).nullable(),
    turnId: z.string().max(200).nullable(),
    /** Whether a replacement session still needs the retained records, or works from them. */
    // True means the next Turn owes a handoff. False marks a session that received one.
    replayHistory: z.boolean().optional()
  })
  .strict()
export type ConversationProviderState = z.infer<typeof conversationProviderStateSchema>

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
    earlierAttempts: z.array(conversationEarlierAttemptRecordSchema).max(1_000).default([]),
    selectedTurnId: id.nullable(),
    status: z.enum(['idle', 'starting', 'active', 'completed', 'interrupted', 'failed']),
    error: z.string().max(300).nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
    provider: conversationProviderStateSchema,
    target: conversationModelTargetSchema.nullable().default(null),
    workItemId: id.nullable().default(null),
    purpose: z.enum(['general', 'planning', 'implementation', 'review']).default('general'),
    permission: conversationPermissionSchema.optional(),
    queuedMessages: z.array(queuedMessageRecordSchema).max(queuedMessagesMax).default([]),
    /** Set while the Conversation is archived. The next Turn removes it. */
    archivedAt: timestamp.optional()
  })
  .strict()
export type ConversationRecord = z.infer<typeof conversationRecordSchema>

export const conversationSchema = conversationRecordSchema
  .extend({
    turns: z.array(conversationTurnSchema).max(10_000),
    earlierAttempts: z.array(conversationEarlierAttemptSchema).max(1_000).default([]),
    retryingTurnId: id.optional(),
    streamRevision: z.number().int().nonnegative().optional(),
    implementationRun: runSchema.nullable().optional(),
    reviewRun: runSchema.nullable().optional(),
    methodRestartAvailable: z.boolean().optional()
  })
  .strict()
export type Conversation = z.infer<typeof conversationSchema>

/** Only a failed user message at the end of a Project or Idea discussion can be resent. */
export function retryableTurn(conversation: Conversation): ConversationTurn | undefined {
  const turn = conversation.turns.at(-1)
  if (
    conversation.purpose !== 'general' ||
    conversation.workItemId ||
    conversation.sourceIdeaId ||
    turn?.status !== 'failed' ||
    turn.endedBy === 'user' ||
    turn.notStarted ||
    turn.promptOrigin !== 'user' ||
    turn.runId
  )
    return undefined
  return turn
}

export const conversationSummarySchema = conversationRecordSchema
  .pick({
    id: true,
    projectId: true,
    sourceIdeaId: true,
    title: true,
    titleIsCustom: true,
    status: true,
    createdAt: true,
    updatedAt: true,
    target: true,
    workItemId: true,
    purpose: true,
    archivedAt: true
  })
  .extend({ latestMessageId: id.nullable(), pendingPermission: z.boolean() })
export type ConversationSummary = z.infer<typeof conversationSummarySchema>

export const conversationWorkingMessage = 'An agent is working in this Conversation.'

export function summarizeConversation(record: ConversationRecord): ConversationSummary {
  const {
    id,
    projectId,
    sourceIdeaId,
    title,
    titleIsCustom,
    status,
    createdAt,
    updatedAt,
    target,
    workItemId,
    purpose,
    archivedAt,
    turns
  } = record
  return {
    id,
    projectId,
    sourceIdeaId,
    title,
    titleIsCustom,
    status,
    createdAt,
    updatedAt,
    target,
    workItemId,
    purpose,
    archivedAt,
    latestMessageId: turns.findLast((turn) => turn.messages.length)?.messages.at(-1)?.id ?? null,
    pendingPermission: turns.some((turn) =>
      turn.activities.some(
        (activity) => activity.type === 'permission' && activity.status === 'pending'
      )
    )
  }
}

/** What to go back to: a saved version of the active Turns, or an earlier attempt with its files. */
export const goBackTargetSchema = z.union([
  z.object({ version: z.number().int().positive() }).strict(),
  z.object({ attemptId: id }).strict()
])
export type GoBackTarget = z.infer<typeof goBackTargetSchema>

/** Why a Conversation cannot be archived now, or null if it can. */
export function archiveBlockedReason({
  status,
  pendingPermission
}: Pick<ConversationSummary, 'status' | 'pendingPermission'>): string | null {
  if (pendingPermission) return 'A request in this Conversation waits for your answer.'
  return status === 'active' || status === 'starting' ? conversationWorkingMessage : null
}

export const conversationRequestSchema = z.union([
  z
    .object({ action: z.literal('search'), query: z.string().min(1).max(1000), fuzzy: z.boolean() })
    .strict(),
  z.object({ action: z.literal('readCapture'), digest: capturedSkillSchema.shape.digest }).strict(),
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
  z.object({ action: z.literal('archive'), conversationId: id }).strict(),
  z.object({ action: z.literal('restore'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('readAttachment'),
      conversationId: id,
      /** The Turn, or the steered message that holds the attachment itself. */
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
            /** Chosen by the sender, so that it can follow the Conversation while its Turn starts. */
            newConversationId: id.optional(),
            prompt,
            target: conversationModelTargetSchema.optional(),
            ...sendOptions
          })
          .strict(),
        z
          .object({
            conversationId: id,
            prompt,
            /** Adds the message to a running Turn where possible, instead of queueing it. */
            steer: z.boolean().optional(),
            ...sendOptions
          })
          .strict()
      ])
    ),
  z
    .object({
      action: z.literal('retryTurn'),
      conversationId: id,
      turnId: id,
      ...turnOptions,
      confirmChanges: z.enum(['changed', 'unknown']).optional()
    })
    .strict(),
  z.object({ action: z.literal('stop'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('removeQueuedMessage'),
      conversationId: id,
      messageId: id
    })
    .strict(),
  z
    .object({
      action: z.literal('resumeQueue'),
      conversationId: id,
      confirmReopenImplementation: z.boolean().optional()
    })
    .strict(),
  z.object({ action: z.literal('gitContext'), projectId: id, workItemId: id.nullable() }).strict(),
  z
    .object({
      action: z.literal('retrySummary'),
      conversationId: id,
      mode: retryActionModeSchema
    })
    .strict(),
  z
    .object({
      action: z.literal('retryPlanning'),
      conversationId: id,
      expectedTurnId: id.nullable().optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('retryImplementation'),
      conversationId: id,
      expectedTurnId: id.nullable().optional(),
      permission: conversationPermissionSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('restartMethod'),
      conversationId: id,
      expectedTurnId: id.nullable().optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('finishImplementation'),
      conversationId: id,
      target: conversationModelTargetSchema.optional()
    })
    .strict(),
  z.object({ action: z.literal('finalizeReview'), conversationId: id }).strict(),
  z.object({ action: z.literal('completeReview'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('retryReview'),
      conversationId: id,
      expectedTurnId: id.nullable().optional()
    })
    .strict(),
  z.object({ action: z.literal('generateReviewChanges'), conversationId: id }).strict(),
  z.object({ action: z.literal('cancelReviewChanges'), conversationId: id }).strict(),
  z.object({ action: z.literal('applyReviewChanges'), conversationId: id, prompt }).strict(),
  z.object({ action: z.literal('implementationChanges'), conversationId: id }).strict(),
  z.object({ action: z.literal('implementationStatus'), conversationId: id }).strict(),
  z.object({ action: z.literal('returnToWorkItemBranch'), conversationId: id }).strict(),
  z.object({ action: z.literal('saveVersion'), conversationId: id }).strict(),
  z.object({ action: z.literal('goBackStatus'), conversationId: id }).strict(),
  z
    .object({
      action: z.literal('previewGoBack'),
      conversationId: id,
      target: goBackTargetSchema
    })
    .strict(),
  z
    .object({ action: z.literal('goBack'), conversationId: id, target: goBackTargetSchema })
    .strict(),
  z.object({ action: z.literal('finishGoBack'), conversationId: id }).strict(),
  z.object({ action: z.literal('promote'), conversationId: id, turnId: id }).strict(),
  z
    .object({
      action: z.literal('acceptPlan'),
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
      action: z.literal('selectPermission'),
      conversationId: id,
      permission: conversationPermissionSchema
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
/** Both effects of going back to a saved version, before anything changes. */
export const goBackPreviewSchema = z
  .object({
    version: savedVersionSchema,
    files: z.array(z.string()),
    /** Files with changes that no version holds yet. */
    unsavedFiles: z.array(z.string()),
    movedTurnIds: z.array(id),
    /** The Turns that become active again. */
    returnedTurnIds: z.array(id),
    /** Whether accepted or pushed work is undone, so that the result needs a new Review. */
    undoesDelivery: z.boolean()
  })
  .strict()
export type GoBackPreview = z.infer<typeof goBackPreviewSchema>

/** Why a message was not sent, although nothing is wrong with it. Nothing has changed. */
export const sendRefusalSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('confirmBranch'),
      /** Whether the checkout left the branch that the sender saw, or only `branch` is not owned. */
      moved: z.boolean(),
      /** Empty without a branch. */
      currentBranch: z.string(),
      /** The branch to switch to, if the message named one. */
      branch: z.string().nullable(),
      /** Whether the message can also run on what is checked out now. */
      canContinue: z.boolean()
    })
    .strict(),
  z
    .object({
      kind: z.literal('checkoutBusy'),
      conversation: z.object({ id, title: z.string() }).strict()
    })
    .strict(),
  z
    .object({
      kind: z.literal('localChanges'),
      branch: z.string(),
      /** The files that Git named. */
      files: z.array(z.string())
    })
    .strict()
])
export type SendRefusal = z.infer<typeof sendRefusalSchema>

/** What the user reads when a message is refused. */
export function describeSendRefusal(refusal: SendRefusal): string {
  switch (refusal.kind) {
    case 'confirmBranch':
      if (!refusal.moved)
        return `Switch to unowned branch ${refusal.branch}? This may carry working tree changes into that branch.`
      return refusal.currentBranch
        ? `The checkout is now on ${refusal.currentBranch}.`
        : 'The checkout is no longer on a branch.'
    case 'checkoutBusy':
      return `${refusal.conversation.title} is working here.`
    case 'localChanges':
      return `Switching to ${refusal.branch} would overwrite your local changes. Commit or move them first.`
  }
}

const openConversation = { conversation: conversationSchema }
const conversationReplies = {
  success: {},
  failure: { refusal: sendRefusalSchema.optional() },
  actions: {
    list: { conversations: z.array(conversationSummarySchema) },
    search: {
      matches: z.array(
        z.object({
          id,
          snippet: z.array(z.object({ text: z.string(), highlighted: z.boolean() })).optional(),
          earlierAttempt: z.boolean().optional()
        })
      )
    },
    readCapture: { files: skillFilesSchema },
    listSkills: { skills: z.array(conversationSkillSchema) },
    readPreset: skillPresetReply,
    selectPreset: skillPresetReply,
    selectPresetSkill: skillPresetReply,
    readAttachment: { attachment: conversationAttachmentSchema },
    gitContext: { gitContext: conversationGitContextSchema },
    retrySummary: { summary: retrySummarySchema },
    acceptPlan: { ...openConversation, implementationTargetRequired: z.boolean() },
    implementationChanges: { diff: z.string().max(10_000_000), hasChanges: z.boolean() },
    implementationStatus: {
      /** Null when the changes could not be read. */
      changeSet: changeSetSchema.nullable(),
      status: changeStatusSchema
    },
    returnToWorkItemBranch: {},
    saveVersion: {
      saved: savedVersionSchema.optional(),
      notSaved: z.string().min(1).max(10_000).optional(),
      output: z.string().max(1_000_000).optional()
    },
    goBackStatus: { blocked: z.string().nullable() },
    previewGoBack: { preview: goBackPreviewSchema },
    goBack: {
      /** Why nothing was restored, with the output of Git or its hooks. */
      notRestored: z.string().min(1).max(10_000).optional(),
      output: z.string().max(1_000_000).optional(),
      /** Why the messages stayed although the files were restored. */
      messagesNotMoved: z.string().min(1).max(10_000).optional()
    },
    finishGoBack: {},
    generateReviewChanges: { implementationChangePrompt: prompt },
    cancelReviewChanges: {},
    read: { conversation: conversationSchema.nullable() },
    startPlanning: openConversation,
    promote: openConversation,
    retryPlanning: openConversation,
    retryImplementation: openConversation,
    finishImplementation: openConversation,
    applyReviewChanges: openConversation,
    finalizeReview: openConversation,
    completeReview: openConversation,
    retryReview: openConversation,
    restartMethod: openConversation,
    retryTurn: openConversation,
    send: openConversation,
    rename: openConversation,
    archive: openConversation,
    restore: openConversation,
    respondToPermission: openConversation,
    selectPermission: openConversation,
    selectTarget: openConversation,
    stop: openConversation,
    removeQueuedMessage: openConversation,
    resumeQueue: openConversation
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

export const conversationStreamEventSchema = z
  .object({
    conversationId: id,
    turnId: id,
    revision: z.number().int().positive(),
    append: z.boolean(),
    text: z.string().max(conversationTextMax)
  })
  .strict()
export type ConversationStreamEvent = z.infer<typeof conversationStreamEventSchema>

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
  subscribe: (conversationId: string) => () => void
  onSummary: (listener: (summary: ConversationSummary) => void) => () => void
  request: <Request extends ConversationRequest>(
    request: Request
  ) => Promise<ConversationReply<Request['action']>>
  onEvent: (listener: (event: ConversationEvent) => void) => () => void
  onStream: (listener: (event: ConversationStreamEvent) => void) => () => void
  onSkills: (listener: (event: ConversationSkillsEvent) => void) => () => void
}
