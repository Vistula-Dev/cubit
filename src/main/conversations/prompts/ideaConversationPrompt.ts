import type { Conversation } from '../../../shared/conversations.ts'
import type { Idea } from '../../../shared/ideas/ideas.ts'
import {
  continuationTurns,
  omissionNotice,
  recordRank,
  selectRecords,
  turnRecords,
  type ContinuationRecord
} from '../continuationRecords.ts'
import type { TurnRequest } from '../TurnRequest.ts'

/** Instructions are sent with every Turn, some of them on a command line with a short limit. */
const optionalTokensMax = 6_000

/**
 * What discussing an Idea needs, including what its other Conversations established. Its own Turns
 * are left out: its provider session knows them or receives them in a handoff.
 */
export function ideaConversationContext(
  idea: Idea,
  conversation: Pick<Conversation, 'id'>,
  related: readonly Conversation[],
  contextTokens?: number | null
): Pick<TurnRequest, 'developerInstructions' | 'evidence'> {
  const conversations = related
    .filter(({ id }) => id !== conversation.id)
    .map(({ id, turns }) => ({
      id,
      turns: continuationTurns(turns).filter(({ status }) => status === 'completed')
    }))
  const agreements = [
    ...idea.findings
      .filter(({ status }) => status === 'adopted')
      .map(({ id, text, sources }) =>
        record(recordRank.required, { adoptedDecision: id, text, sources })
      ),
    ...idea.questions.map(({ id, text, blocking, answer }) =>
      record(blocking || answer ? recordRank.required : recordRank.latest, {
        question: id,
        text,
        blocking,
        answer
      })
    )
  ]
  const history = conversations
    .flatMap(({ id, turns }) => turns.map((turn) => ({ id, turn })))
    .sort((left, right) => left.turn.createdAt.localeCompare(right.turn.createdAt))
    .flatMap(({ id, turn }) => turnRecords(id, [turn]))
    // Only what the human adopted is required; this is discussion about it.
    .map(
      ({ line }, index, all) =>
        ({ line, rank: index >= all.length - 2 ? recordRank.latest : recordRank.human }) as const
    )
  const { lines, omitted } = selectRecords(
    [...agreements, ...history],
    Math.min(optionalTokensMax, Math.floor((contextTokens ?? Infinity) / 8))
  )
  return {
    developerInstructions: `You are discussing Idea ${idea.id}: ${idea.title}. Objective: ${idea.objective}.
Discovery is advisory and read-only. Never write files, run implementation, create worktrees, commit, publish, deploy, or cause external side effects through tools or MCPs. Findings are proposals; only the human can adopt decisions, answer blocking questions, or review a specification. Repository attachment is context only. Discussion evidence may include unaccepted suggestions; treat only the adopted decisions as approved.
${omissionNotice(conversation.id, omitted)}
Current adopted decisions, tracked questions, and messages of related source Conversations, one JSON object per line:\n${lines.join('\n')}`,
    ...(omitted ? { evidence: { questions: idea.questions, conversations } } : {})
  }
}

function record(rank: ContinuationRecord['rank'], value: object): ContinuationRecord {
  return { rank, line: JSON.stringify(value) }
}
