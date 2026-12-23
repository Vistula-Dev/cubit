import {
  conversationCitationSchema,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'

/** Adds the sources of a web search to the Turn and returns whether any was new or different. */
export function mergeCitations(turn: ConversationTurnRecord, results: unknown[]): boolean {
  const citations = new Map((turn.citations ?? []).map((citation) => [citation.refId, citation]))
  let changed = false
  for (const result of results) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) continue
    const source = result as Record<string, unknown>
    const citation = conversationCitationSchema.safeParse({
      refId: source.ref_id,
      title: source.title,
      url: source.url
    })
    if (citation.success && (citations.has(citation.data.refId) || citations.size < 1000)) {
      changed ||=
        JSON.stringify(citations.get(citation.data.refId)) !== JSON.stringify(citation.data)
      citations.set(citation.data.refId, citation.data)
    }
  }
  if (!changed) return false
  turn.citations = [...citations.values()]
  return true
}
