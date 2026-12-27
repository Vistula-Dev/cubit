import { ideaStore } from '../workbench/entityStores'
import { useEntityList } from '../workbench/useEntityStore'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useEffect, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type { Idea, IdeaReply, IdeaRequest } from '../../../../shared/ideas/ideas'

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
  const ideas = useEntityList(ideaStore)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useCallback(
    <Request extends IdeaRequest>(input: Request): Promise<SuccessfulReply<Request> | null> =>
      window.api.ideas
        .request(input)
        .catch(() => ({ ok: false, error: unavailableMessage }) as const)
        .then((reply) => {
          setError(replyError(reply))
          if (!reply.ok) return null
          if ('ideas' in reply) {
            ideaStore.replace(reply.ideas)
            setLoaded(true)
          }
          return reply as SuccessfulReply<Request>
        }),
    []
  )
  useEffect(() => {
    const unsubscribe = window.api.ideas.onChanged((reply) => {
      if (reply.ok) ideaStore.replace(reply.ideas)
    })
    void request({ action: 'state' })
    return unsubscribe
  }, [request])
  return { ideas, loaded, error, request }
}
