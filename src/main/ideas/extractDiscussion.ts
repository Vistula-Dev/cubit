import { UserFacingError } from '../UserFacingError.ts'
import type { ProviderId } from '../../shared/providers.ts'
import { isSuggestedAnswerDismissed } from '../../shared/ideas/ideas.ts'
import {
  extractedDiscussionSuggestionsSchema,
  type ExtractedDiscussionSuggestions,
  type ExtractionMode,
  type IdeaDiscussionSuggestions
} from '../../shared/ideas/suggestions.ts'
import {
  discussionMessages,
  generateIdeaContent,
  ideaContentMaxContextLength,
  ideaContext,
  validateDiscussionSources,
  type DiscussionMessage,
  type IdeaContentContext,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

export interface ExtractDiscussionInput extends IdeaGenerationInput {
  mode?: ExtractionMode
}

export interface ExtractDiscussionResult {
  extracted: ExtractedDiscussionSuggestions | null
  analyzedMessageIds: string[]
  analyzedIdeaUpdatedAt: string
  mode: ExtractionMode
  providerId: ProviderId
  modelId: string
}

function compactExistingSuggestions(suggestions: IdeaDiscussionSuggestions): {
  findings: Array<{
    id: string
    text: string
    sources: IdeaDiscussionSuggestions['findings'][number]['sources']
  }>
  questions: Array<{
    id: string
    text: string
    blocking: boolean
    sources: IdeaDiscussionSuggestions['questions'][number]['sources']
  }>
  answers: Array<{
    id: string
    questionId: string
    answer: string
    sources: IdeaDiscussionSuggestions['answers'][number]['sources']
  }>
} {
  return {
    findings: suggestions.findings.map(({ id, text, sources }) => ({ id, text, sources })),
    questions: suggestions.questions.map(({ id, text, blocking, sources }) => ({
      id,
      text,
      blocking,
      sources
    })),
    answers: suggestions.answers.map(({ id, questionId, answer, sources }) => ({
      id,
      questionId,
      answer,
      sources
    }))
  }
}

function fitIncrementalContext<Context extends IdeaContentContext>(
  buildContext: (messages: DiscussionMessage[]) => Context,
  earlierMessages: DiscussionMessage[],
  newMessages: DiscussionMessage[]
): Context {
  const combine = (keptEarlier: DiscussionMessage[]): DiscussionMessage[] =>
    [...keptEarlier, ...newMessages].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  let start = 0
  let context = buildContext(combine(earlierMessages))
  while (
    start < earlierMessages.length &&
    JSON.stringify(context).length > ideaContentMaxContextLength
  ) {
    start += Math.max(1, Math.ceil((earlierMessages.length - start) / 2))
    context = buildContext(combine(earlierMessages.slice(start)))
  }
  return context
}

export async function extractDiscussion(
  input: ExtractDiscussionInput
): Promise<ExtractDiscussionResult> {
  const mode: ExtractionMode = input.mode ?? 'incremental'
  const allMessages = discussionMessages(input.conversations)
  if (!allMessages.length) throw new UserFacingError('Discuss your Idea before extracting content.')
  const analyzedMessageIds = allMessages.map((message) => message.source.messageId)
  const analyzedIdeaUpdatedAt = input.idea.updatedAt
  const previous = input.idea.suggestions
  const incremental = mode === 'incremental' && Boolean(previous?.analyzedMessageIds.length)
  const analyzed = incremental ? new Set(previous!.analyzedMessageIds) : new Set<string>()
  const newMessages = incremental
    ? allMessages.filter((message) => !analyzed.has(message.source.messageId))
    : allMessages
  const ideaChanged =
    Boolean(previous?.analyzedIdeaUpdatedAt) &&
    previous!.analyzedIdeaUpdatedAt !== analyzedIdeaUpdatedAt
  if (incremental && !newMessages.length && !ideaChanged) {
    return {
      extracted: null,
      analyzedMessageIds: previous!.analyzedMessageIds,
      analyzedIdeaUpdatedAt,
      mode,
      providerId: input.target.providerId,
      modelId: input.target.modelId
    }
  }
  const earlierMessages = incremental
    ? allMessages
        .filter((message) => analyzed.has(message.source.messageId))
        .map((message) => ({ ...message, contextOnly: true as const }))
    : []
  const baseContext = ideaContext(input)
  const existingSuggestions = previous ? compactExistingSuggestions(previous) : undefined
  const buildContext = (messages: DiscussionMessage[]): IdeaContentContext => ({
    ...baseContext,
    messages,
    ...(existingSuggestions ? { existingSuggestions } : {})
  })
  const context = incremental
    ? fitIncrementalContext(buildContext, earlierMessages, newMessages)
    : buildContext(allMessages)

  const instructions = [
    'Suggest a concise title and objective, useful findings, genuinely unresolved questions, and answers the human already supplied to existing unanswered question IDs.',
    'Cite source messages for every finding/question/answer.',
    'Answers must cite human messages only; never infer an answer from agent suggestions.',
    'Omit findings already retained and questions already tracked or answered in the discussion.',
    'Do not adopt decisions or overwrite human answers.',
    'Use the latest human corrections across all chats.',
    incremental && newMessages.length
      ? 'Messages marked contextOnly were already analyzed; use them only for understanding and extract suggestions only from messages without contextOnly.'
      : incremental
        ? 'The Idea details or open questions changed since the last extraction; use messages marked contextOnly only to check for updates relevant to the changed Idea material.'
        : '',
    existingSuggestions
      ? 'When updating an item from existingSuggestions, include its id so existing review state stays attached.'
      : '',
    'Return empty arrays when nothing new is supported.'
  ]
    .filter(Boolean)
    .join(' ')

  const extracted = await generateIdeaContent(
    input,
    extractedDiscussionSuggestionsSchema,
    promptTasks.discoveries,
    instructions,
    context
  )
  for (const finding of [...extracted.findings, ...extracted.questions])
    validateDiscussionSources(finding.sources, input.conversations)
  const questionIds = new Set<string>()
  for (const answer of extracted.answers) {
    if (
      !input.idea.questions.some(
        (question) => question.id === answer.questionId && !question.answer
      ) ||
      questionIds.has(answer.questionId)
    )
      throw new UserFacingError(
        'A suggested answer must refer to one existing unanswered question.'
      )
    questionIds.add(answer.questionId)
    validateDiscussionSources(answer.sources, input.conversations, 'user')
  }
  return {
    extracted: {
      ...extracted,
      answers: extracted.answers.filter((answer) => !isSuggestedAnswerDismissed(input.idea, answer))
    },
    analyzedMessageIds,
    analyzedIdeaUpdatedAt,
    mode,
    providerId: input.target.providerId,
    modelId: input.target.modelId
  }
}
