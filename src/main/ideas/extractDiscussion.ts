import { UserFacingError } from '../UserFacingError.ts'
import {
  ideaDiscussionSuggestionsSchema,
  isSuggestedAnswerDismissed,
  type IdeaDiscussionSuggestions
} from '../../shared/ideas/ideas.ts'
import {
  generateIdeaContent,
  validateDiscussionSources,
  type IdeaGenerationInput
} from './generateIdeaContent.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

export async function extractDiscussion(
  input: IdeaGenerationInput
): Promise<IdeaDiscussionSuggestions> {
  const suggestions = await generateIdeaContent(
    input,
    ideaDiscussionSuggestionsSchema,
    promptTasks.discoveries,
    'Suggest a concise title and objective, useful findings, genuinely unresolved questions, and answers the human already supplied to existing unanswered question IDs. Cite source messages for every finding/question/answer. Answers must cite human messages only; never infer an answer from agent suggestions. Omit findings already retained and questions already tracked or answered in the discussion. Do not adopt decisions or overwrite human answers. Use the latest human corrections across all chats. Return empty arrays when nothing new is supported.'
  )
  for (const finding of [...suggestions.findings, ...suggestions.questions])
    validateDiscussionSources(finding.sources, input.conversations)
  const questionIds = new Set<string>()
  for (const answer of suggestions.answers) {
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
    ...suggestions,
    answers: suggestions.answers.filter((answer) => !isSuggestedAnswerDismissed(input.idea, answer))
  }
}
