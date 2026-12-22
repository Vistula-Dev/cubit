import { useCallback, useEffect, useState } from 'react'
import type { Idea, IdeaRequest } from '../../../../shared/ideas'

export interface IdeaState {
  ideas: Idea[]
  loaded: boolean
  error: string | null
  request: (input: IdeaRequest) => Promise<Idea[] | null>
}

export function useIdeas(): IdeaState {
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useCallback(async (input: IdeaRequest): Promise<Idea[] | null> => {
    try {
      const reply = await window.api.ideas.request(input)
      if (!reply.ok) throw new Error(reply.error)
      setIdeas(reply.ideas)
      setError(null)
      setLoaded(true)
      return reply.ideas
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Idea controls are unavailable.')
      return null
    }
  }, [])
  useEffect(() => {
    const unsubscribe = window.api.ideas.onChanged((reply) => {
      if (reply.ok) setIdeas(reply.ideas)
    })
    const initial = setTimeout(() => void request({ action: 'state' }), 0)
    return () => {
      clearTimeout(initial)
      unsubscribe()
    }
  }, [request])
  return { ideas, loaded, error, request }
}
