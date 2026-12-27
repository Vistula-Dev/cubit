import type { Conversation } from '../../../shared/conversations'

export function preserveUnchangedTurns(
  previous: Conversation | null,
  next: Conversation | null
): Conversation | null {
  if (!previous || !next || previous.id !== next.id) return next
  const previousTurns = new Map(previous.turns.map((turn) => [turn.id, turn]))
  const turns = next.turns.map((turn) => {
    const old = previousTurns.get(turn.id)
    if (!old) return turn
    if (JSON.stringify(old) === JSON.stringify(turn)) return old
    if (JSON.stringify(old.citations) === JSON.stringify(turn.citations))
      return { ...turn, citations: old.citations }
    return turn
  })
  return { ...next, turns }
}
