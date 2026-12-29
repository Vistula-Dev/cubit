import type { Conversation, ConversationTurn } from '../../../shared/conversations'

function preserveTurnList(
  previous: readonly ConversationTurn[],
  next: readonly ConversationTurn[]
): ConversationTurn[] {
  const previousTurns = new Map(previous.map((turn) => [turn.id, turn]))
  return next.map((turn) => {
    const old = previousTurns.get(turn.id)
    if (!old) return turn
    if (JSON.stringify(old) === JSON.stringify(turn)) return old
    if (JSON.stringify(old.citations) === JSON.stringify(turn.citations))
      return { ...turn, citations: old.citations }
    return turn
  })
}

export function preserveUnchangedTurns(
  previous: Conversation | null,
  next: Conversation | null
): Conversation | null {
  if (!previous || !next || previous.id !== next.id) return next
  const turns = preserveTurnList(previous.turns, next.turns)
  const previousAttempts = new Map(
    (previous.earlierAttempts ?? []).map((attempt) => [attempt.id, attempt])
  )
  const earlierAttempts = (next.earlierAttempts ?? []).map((attempt) => {
    const old = previousAttempts.get(attempt.id)
    if (!old) return attempt
    if (JSON.stringify(old) === JSON.stringify(attempt)) return old
    return { ...attempt, turns: preserveTurnList(old.turns, attempt.turns) }
  })
  return { ...next, turns, earlierAttempts }
}
