import { useCallback, useEffect, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type { Idea, IdeaReply, IdeaRequest } from '../../../../shared/ideas'

type SuccessfulReply<Request extends IdeaRequest> = Extract<
  IdeaReply<Request['action']>,
  { ok: true }
>

export interface IdeaState {
  ideas: Idea[]
  loaded: boolean
  error: string | null
  /** Resolves with the reply, or with null when the request failed and `error` says why. */
  request: <Request extends IdeaRequest>(input: Request) => Promise<SuccessfulReply<Request> | null>
}

export function useIdeas(): IdeaState {
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useCallback(
    async <Request extends IdeaRequest>(
      input: Request
    ): Promise<SuccessfulReply<Request> | null> => {
      try {
        const reply = await window.api.ideas.request(input)
        setError(replyError(reply))
        if (!reply.ok) return null
        setIdeas(reply.ideas)
        setLoaded(true)
        return reply as SuccessfulReply<Request>
      } catch {
        setError('Idea controls are unavailable. Restart Cubit and retry.')
        return null
      }
    },
    []
  )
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
