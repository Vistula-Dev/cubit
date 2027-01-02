import { conversationModelTargetSchema } from '../modelTargets.ts'
import { replySchemaFor, type ActionReply, type ReplyContract } from '../actionReply.ts'
import { z } from 'zod'
import { breakdownContentSchema, breakdownRevisionSchema } from './ideaDelivery.ts'
import { discussionContextSchema } from './discussionContext.ts'
import { researchBaselineSchema } from './researchBaseline.ts'
import { specificationSourcesSchema } from './specificationSources.ts'
import { skillMethodSchema } from '../skillMethods.ts'
import {
  ideaRequirementSchema,
  ideaSourceKey,
  ideaSourceSchema,
  ideaText as text
} from './ideaEvidence.ts'
import { specificationCountersSchema, specificationRecordIdSchema } from './specificationIds.ts'
import {
  extractionModeSchema,
  ideaDiscussionSuggestionsSchema,
  type ExtractionMode,
  type ExtractedDiscussionSuggestions,
  type IdeaDiscussionSuggestions,
  type SuggestedAnswer,
  type SuggestedFinding,
  type SuggestedQuestion,
  type SuggestionProvenance
} from './suggestions.ts'

const id = z.uuid()
export const ideaTitleMaxLength = 200
const ideaTitle = z.string().trim().min(1).max(ideaTitleMaxLength)
export type IdeaSource = z.infer<typeof ideaSourceSchema>
const sources = z.array(ideaSourceSchema).max(1000)
/** The discussions that a Specification was drafted from. Missing if it was written by hand. */
const sourceConversationIds = z.array(id).max(1000).optional()
const dismissedAnswerSchema = z.object({ questionId: id, sources: sources.min(1) }).strict()

/** Whether a suggested answer has no new evidence beyond what was already dismissed for its question. */
export function isSuggestedAnswerDismissed(
  idea: Pick<Idea, 'dismissedAnswers'>,
  candidate: { questionId: string; sources: IdeaSource[] }
): boolean {
  const dismissedKeys = new Set(
    (idea.dismissedAnswers ?? [])
      .filter((entry) => entry.questionId === candidate.questionId)
      .flatMap((entry) => entry.sources.map(ideaSourceKey))
  )
  return (
    dismissedKeys.size > 0 &&
    candidate.sources.every((source) => dismissedKeys.has(ideaSourceKey(source)))
  )
}
export {
  extractionModeSchema,
  ideaDiscussionSuggestionsSchema,
  type ExtractionMode,
  type ExtractedDiscussionSuggestions,
  type IdeaDiscussionSuggestions,
  type SuggestedAnswer,
  type SuggestedFinding,
  type SuggestedQuestion,
  type SuggestionProvenance
}
export const specificationContentSchema = z
  .object({
    problem: text,
    intendedBehavior: text,
    requirements: z.array(ideaRequirementSchema).min(1).max(1000),
    constraints: z.string().max(100_000),
    nonGoals: z.string().max(100_000),
    decisionIds: z.array(id).max(1000),
    sources
  })
  .strict()
export type SpecificationContent = z.infer<typeof specificationContentSchema>
export const requirementRelationSchema = z
  .object({
    kind: z.enum(['split', 'merged', 'superseded']),
    requirementId: id,
    successorIds: z.array(id).min(1).max(1000)
  })
  .strict()
/** Which requirements took the place of one that is no longer in the Specification. */
export type RequirementRelation = z.infer<typeof requirementRelationSchema>
export const specificationRevisionSchema = z
  .object({
    id,
    number: z.number().int().positive(),
    content: specificationContentSchema,
    questions: z.array(
      z
        .object({
          id,
          text,
          blocking: z.boolean(),
          answer: z.string().max(100_000).nullable(),
          answerSources: sources.optional()
        })
        .strict()
    ),
    decisions: z.array(z.object({ id, text, sources }).strict()),
    requirementRelations: z.array(requirementRelationSchema).max(1000).optional(),
    createdAt: z.iso.datetime(),
    reviewedAt: z.iso.datetime().nullable(),
    method: skillMethodSchema.optional(),
    sourceConversationIds
  })
  .strict()
export type SpecificationRevision = z.infer<typeof specificationRevisionSchema>
export const ideaSchema = z
  .object({
    id,
    title: ideaTitle,
    objective: text,
    projectId: id.nullable(),
    archived: z.boolean(),
    conversationIds: z.array(id).min(1).max(1000),
    /** The discussions that the user keeps out of the Specification. */
    excludedConversationIds: z.array(id).max(1000).optional(),
    findings: z
      .array(
        z
          .object({
            id,
            text,
            sources: sources.min(1),
            status: z.enum(['proposed', 'adopted', 'rejected'])
          })
          .strict()
      )
      .max(1000),
    dismissedQuestions: z.array(text).max(1000).optional(),
    dismissedAnswers: z.array(dismissedAnswerSchema).max(1000).optional(),
    scopeProposals: z
      .array(
        z
          .object({
            id,
            workItemId: id,
            taskUrl: z.url(),
            content: z.string().max(100_000),
            acceptedRevisionId: id.nullable(),
            detectedAt: z.iso.datetime()
          })
          .strict()
      )
      .max(1000)
      .optional(),
    questions: z
      .array(
        z
          .object({
            id,
            text,
            blocking: z.boolean(),
            answer: z.string().trim().min(1).max(100_000).nullable(),
            answerSources: sources.optional()
          })
          .strict()
      )
      .max(1000),
    revisions: z.array(specificationRevisionSchema).max(1000),
    specificationCounters: specificationCountersSchema.optional(),
    breakdowns: z.array(breakdownRevisionSchema).max(1000).optional(),
    generatedSpecification: z
      .object({
        content: specificationContentSchema,
        method: skillMethodSchema.optional()
      })
      .strict()
      .optional(),
    suggestions: ideaDiscussionSuggestionsSchema.optional(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime()
  })
  .strict()
export type Idea = z.infer<typeof ideaSchema>

export const ideaProjectDefaultsSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(100_000)
  })
  .strict()
export type IdeaProjectDefaults = z.infer<typeof ideaProjectDefaultsSchema>

const generationTarget = conversationModelTargetSchema.optional()
export const ideaRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('projectDefaults'),
      ideaId: id,
      conversationId: id,
      target: generationTarget
    })
    .strict(),
  z
    .object({
      action: z.literal('generateBreakdown'),
      ideaId: id,
      conversationId: id,
      revisionId: id,
      baseBreakdownId: id.nullable(),
      target: generationTarget
    })
    .strict(),
  z
    .object({
      action: z.literal('saveBreakdown'),
      ideaId: id,
      revisionId: id,
      baseBreakdownId: id.nullable(),
      content: breakdownContentSchema
    })
    .strict(),
  z.object({ action: z.literal('reviewBreakdown'), ideaId: id, breakdownId: id }).strict(),
  z
    .object({ action: z.literal('createBatch'), ideaId: id, breakdownId: id, conversationId: id })
    .strict(),
  z
    .object({
      action: z.literal('adoptSpecification'),
      ideaId: id,
      workItemId: id,
      revisionId: id,
      inputId: id,
      mode: z.enum(['adopt', 'followUp']),
      conversationId: id,
      replacements: z
        .object({
          requirements: z.record(id, id).optional(),
          decisions: z.record(id, id).optional()
        })
        .strict()
        .optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('cancelGeneration'),
      ideaId: id,
      kind: z.enum(['discovery', 'artifact']).optional()
    })
    .strict(),
  z.object({ action: z.literal('state') }).strict(),
  z.object({ action: z.literal('researchBaseline'), ideaId: id }).strict(),
  z.object({ action: z.literal('specificationSources'), ideaId: id }).strict(),
  z
    .object({
      action: z.literal('setSourceIncluded'),
      ideaId: id,
      conversationId: id,
      included: z.boolean()
    })
    .strict(),
  z
    .object({
      action: z.literal('create'),
      id: id.optional(),
      title: ideaSchema.shape.title.optional(),
      objective: text,
      projectId: id.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('edit'),
      ideaId: id,
      title: ideaSchema.shape.title,
      objective: text
    })
    .strict(),
  z.object({ action: z.literal('archive'), ideaId: id, archived: z.boolean() }).strict(),
  z.object({ action: z.literal('attach'), ideaId: id, projectId: id }).strict(),
  z
    .object({
      action: z.literal('startDiscussion'),
      ideaId: id,
      title: ideaSchema.shape.title.optional(),
      target: conversationModelTargetSchema.optional(),
      context: discussionContextSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('changeContext'),
      ideaId: id,
      conversationId: id,
      context: discussionContextSchema,
      /** Whether a new session that a narrower context needs still receives the earlier messages. */
      keepMessages: z.boolean()
    })
    .strict(),
  z
    .object({
      action: z.literal('propose'),
      ideaId: id,
      text,
      sources: sources.min(1),
      suggestionId: id.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('decide'),
      ideaId: id,
      findingId: id,
      status: z.enum(['adopted', 'rejected', 'proposed'])
    })
    .strict(),
  z
    .object({
      action: z.literal('addQuestion'),
      ideaId: id,
      text,
      blocking: z.boolean(),
      suggestionId: id.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('dismissQuestion'),
      ideaId: id,
      text,
      suggestionId: id.optional()
    })
    .strict(),
  z.object({ action: z.literal('dismissScopeProposal'), ideaId: id, proposalId: id }).strict(),
  z
    .object({
      action: z.literal('answer'),
      ideaId: id,
      questionId: id,
      answer: text,
      expectedAnswer: z.string().trim().min(1).max(100_000).nullable().optional(),
      sources: sources.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('confirmAnswer'),
      ideaId: id,
      questionId: id,
      answer: text,
      sources: sources.min(1),
      suggestionId: id.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('dismissAnswer'),
      ideaId: id,
      questionId: id,
      sources: sources.min(1)
    })
    .strict(),
  z
    .object({
      action: z.literal('extract'),
      ideaId: id,
      conversationId: id,
      target: generationTarget,
      mode: extractionModeSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('generateSpecification'),
      ideaId: id,
      conversationId: id,
      baseRevisionId: id.nullable(),
      target: generationTarget
    })
    .strict(),
  z
    .object({
      action: z.literal('allocateSpecificationIds'),
      ideaId: id,
      requirements: z.number().int().min(0).max(100),
      criteria: z.number().int().min(0).max(100)
    })
    .strict(),
  z
    .object({
      action: z.literal('saveSpecification'),
      ideaId: id,
      baseRevisionId: id.nullable(),
      content: specificationContentSchema,
      sourceConversationIds
    })
    .strict(),
  z.object({ action: z.literal('reviewSpecification'), ideaId: id, revisionId: id }).strict()
])
export type IdeaRequest = z.infer<typeof ideaRequestSchema>
const ideaReplies = {
  success: {},
  failure: {
    projectUnavailable: z.literal(true).optional()
  },
  actions: {
    state: { ideas: z.array(ideaSchema) },
    /** Null if the Idea has no Project. */
    researchBaseline: { researchBaseline: researchBaselineSchema.nullable() },
    specificationSources: { specificationSources: specificationSourcesSchema },
    saveSpecification: { revision: specificationRevisionSchema },
    allocateSpecificationIds: {
      requirements: z.array(specificationRecordIdSchema),
      criteria: z.array(specificationRecordIdSchema)
    },
    create: { ideaId: id },
    startDiscussion: { conversationId: id },
    generateSpecification: { generatedContent: specificationContentSchema, sourceConversationIds },
    extract: { discussionSuggestions: ideaDiscussionSuggestionsSchema },
    projectDefaults: { projectDefaults: ideaProjectDefaultsSchema }
  }
} satisfies ReplyContract
export type IdeaReply<Action extends IdeaRequest['action'] = IdeaRequest['action']> = ActionReply<
  typeof ideaReplies,
  Action
>
export function ideaReplySchema<Request extends { action: string }>(
  request: Request
): z.ZodType<ActionReply<typeof ideaReplies, Request['action']>> {
  return replySchemaFor(ideaReplies, request)
}
export interface IdeaAPI {
  request: <Request extends IdeaRequest>(input: Request) => Promise<IdeaReply<Request['action']>>
  onChanged: (listener: (reply: IdeaReply<'state'>) => void) => () => void
}
