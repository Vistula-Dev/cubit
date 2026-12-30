import { useEffect, useState } from 'react'
import type { SearchFragment } from '../../../../../shared/search.ts'

export interface ConversationMatch {
  snippet?: SearchFragment[]
  earlierAttempt?: boolean
}

export type ConversationMatches = Map<string, ConversationMatch>

export interface ConversationSearchState {
  matches: ConversationMatches
  pending: boolean
  error: string | null
}

const emptyMatches: ConversationMatches = new Map()
const searchDelayMs = 100
const fallbackError = 'Could not search conversations.'

interface CompletedConversationSearch {
  key: string
  matches: ConversationMatches
  error: string | null
}

/** Searches conversation messages with debounce, clearing old excerpts and ignoring late replies. */
export function useConversationMatches(
  query: string,
  fuzzy: boolean,
  enabled: boolean,
  requestVersion = 0
): ConversationSearchState {
  const [completed, setCompleted] = useState<CompletedConversationSearch | null>(null)
  const active = enabled && Boolean(query.trim())
  const [activation, setActivation] = useState({ active, epoch: 0 })
  const epoch = activation.active === active ? activation.epoch : activation.epoch + Number(active)
  if (activation.active !== active) {
    setActivation({ active, epoch })
  }
  const requestKey = `${epoch}:${requestVersion}:${fuzzy}:${query}`
  useEffect(() => {
    if (!active) return
    let current = true
    const timer = setTimeout(() => {
      void window.api.conversations
        .request({ action: 'search', query, fuzzy })
        .then((reply) => {
          if (!current) return
          if (reply.ok) {
            setCompleted({
              key: requestKey,
              matches: new Map(
                reply.matches.map(({ id, snippet, earlierAttempt }) => [
                  id,
                  { snippet, earlierAttempt }
                ])
              ),
              error: null
            })
          } else {
            setCompleted({
              key: requestKey,
              matches: emptyMatches,
              error: reply.error || fallbackError
            })
          }
        })
        .catch(() => {
          if (!current) return
          setCompleted({ key: requestKey, matches: emptyMatches, error: fallbackError })
        })
    }, searchDelayMs)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [active, query, fuzzy, requestKey])
  if (!active) return { matches: emptyMatches, pending: false, error: null }
  if (completed?.key === requestKey) {
    return { matches: completed.matches, pending: false, error: completed.error }
  }
  return { matches: emptyMatches, pending: true, error: null }
}
