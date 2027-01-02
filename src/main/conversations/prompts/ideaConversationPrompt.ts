import type { Conversation } from '../../../shared/conversations.ts'
import {
  discussionContextOf,
  includesQuestions,
  type DiscussionContext
} from '../../../shared/ideas/discussionContext.ts'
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

const readOnlyRules =
  'Discovery is advisory and read-only. Never write files, run implementation, create worktrees, commit, publish, deploy, or cause external side effects through tools or MCPs. Findings are proposals; only the human can adopt decisions, answer blocking questions, or review a specification. Repository attachment is context only.'

/** The records of an Idea that an agent may learn in this context. */
export function permittedRecords(
  { title, objective, findings, questions }: Idea,
  context: DiscussionContext
): Pick<Idea, 'objective' | 'questions'> & {
  /** Null outside the shared context, because discussions can suggest it. */
  title: string | null
  decisions: Array<
    Pick<Idea['findings'][number], 'id' | 'text'> & {
      sources?: Idea['findings'][number]['sources']
    }
  >
} {
  const shared = context.mode === 'shared'
  return {
    title: shared ? title : null,
    objective,
    decisions:
      context.mode === 'independent'
        ? []
        : findings
            .filter(({ status }) => status === 'adopted')
            // Sources point into discussions that only the shared context may read.
            .map(({ id, text, sources }) => ({ id, text, ...(shared ? { sources } : {}) })),
    questions: includesQuestions(context) ? questions : []
  }
}

/**
 * What discussing an Idea needs, as far as the context of the discussion permits it. Its own Turns
 * are left out: its provider session knows them or receives them in a handoff.
 */
export function ideaConversationContext(
  idea: Idea,
  conversation: Pick<Conversation, 'id' | 'discussionContext'>,
  related: readonly Conversation[],
  contextTokens?: number | null
): Pick<TurnRequest, 'developerInstructions' | 'evidence'> {
  const context = discussionContextOf(conversation)
  const permitted = permittedRecords(idea, context)
  const conversations = (context.mode === 'shared' ? related : [])
    .filter(({ id }) => id !== conversation.id)
    .map(({ id, turns }) => ({
      id,
      turns: continuationTurns(turns).filter(({ status }) => status === 'completed')
    }))
  const agreements = [
    ...permitted.decisions.map(({ id, text, sources }) =>
      record(recordRank.required, { adoptedDecision: id, text, sources })
    ),
    ...permitted.questions.map(({ id, text, blocking, answer }) =>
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
  const records = lines.join('\n')
  return {
    developerInstructions: [
      `You are discussing Idea ${idea.id}${permitted.title === null ? '' : `: ${permitted.title}`}. Objective: ${permitted.objective}.`,
      readOnlyRules,
      modeInstructions(context, records),
      omissionNotice(conversation.id, omitted)
    ]
      .filter(Boolean)
      .join('\n'),
    ...(omitted ? { evidence: { questions: permitted.questions, conversations } } : {})
  }
}

function modeInstructions(context: DiscussionContext, records: string): string {
  switch (context.mode) {
    case 'shared':
      return `Discussion evidence may include unaccepted suggestions; treat only the adopted decisions as approved.
Current adopted decisions, tracked questions, and messages of related source Conversations, one JSON object per line:\n${records}`
    case 'decisionsOnly':
      return `Treat the adopted decisions as approved.
Current adopted decisions${context.questions ? ' and tracked questions' : ''}, one JSON object per line:\n${records}`
    case 'independent':
      return 'The human asked for an independent assessment. Form your own view from the objective, the messages of this Conversation, and the sources that you can read here.'
  }
}

function record(rank: ContinuationRecord['rank'], value: object): ContinuationRecord {
  return { rank, line: JSON.stringify(value) }
}
