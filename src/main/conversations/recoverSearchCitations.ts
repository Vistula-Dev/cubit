import { z } from 'zod'
import type { Conversation } from '../../shared/conversations.ts'

const agentMessage = z.object({ type: z.literal('agentMessage'), text: z.string().max(1_000_000) })
const searchResults = z.object({
  type: z.literal('webSearch'),
  results: z.array(z.unknown()).max(1000).nullish()
})

export function missingSearchCitations(turn: Conversation['turns'][number]): boolean {
  const available = new Set(turn.citations?.map(({ refId }) => refId))
  const markers = turn.assistantText.matchAll(/\uE200cite\uE202([^\uE201]+)\uE201/g)
  return [...markers].some((match) => match[1].split('\uE202').some((id) => !available.has(id)))
}

export function recoverSearchCitations(
  conversation: Conversation,
  /** The items of each Turn in the history of the provider. */
  history: unknown[][]
): Array<{ turnId: string; results: unknown[] }> {
  return conversation.turns.flatMap((turn) => {
    if (!missingSearchCitations(turn)) return []
    const candidates = history.filter((items) =>
      items.some((item) => {
        const message = agentMessage.safeParse(item)
        return (
          message.success &&
          message.data.text.includes('\uE200cite\uE202') &&
          turn.assistantText.includes(message.data.text)
        )
      })
    )
    if (candidates.length !== 1) return []
    const results = candidates[0].flatMap((item) => {
      const parsed = searchResults.safeParse(item)
      return parsed.success ? (parsed.data.results ?? []) : []
    })
    return results.length ? [{ turnId: turn.id, results }] : []
  })
}
