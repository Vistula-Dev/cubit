import type { Conversation } from '../../../shared/conversations.ts'
import type { Idea } from '../../../shared/ideas/ideas.ts'

const contextLimit = 100_000

/** Instructions for discussing an Idea, including what its other Conversations established. */
export function ideaConversationInstructions(
  idea: Idea,
  conversation: Conversation,
  related: readonly Conversation[]
): string {
  const history = related
    // A resumed provider session already knows its own Turns.
    .filter(({ id }) => id !== conversation.id || !conversation.provider.threadId)
    .flatMap(({ id, turns }) =>
      turns
        .filter(({ status }) => status === 'completed')
        .flatMap((turn) =>
          turn.messages.map((message) => ({
            createdAt: message.createdAt,
            text: `[${id}/${turn.id}/${message.id}] ${message.role}: ${message.content}`
          }))
        )
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map(({ text }) => text)
    .join('\n')
    .slice(-contextLimit)
  const agreements = JSON.stringify({
    adoptedDecisions: idea.findings.filter(({ status }) => status === 'adopted'),
    questions: idea.questions
  }).slice(-contextLimit)
  return `You are discussing Idea ${idea.id}: ${idea.title}. Objective: ${idea.objective}.
Discovery is advisory and read-only. Never write files, run implementation, create worktrees, commit, publish, deploy, or cause external side effects through tools or MCPs. Findings are proposals; only the human can adopt decisions, answer blocking questions, or review a specification. Repository attachment is context only. Discussion evidence may include unaccepted suggestions; treat only the adopted decisions as approved.
Current adopted decisions and tracked questions (latest ${contextLimit} characters):\n${agreements}
Retained source Conversation context (latest ${contextLimit} characters):\n${history}`
}
