import { useCallback } from 'react'
import { useTrackedRequest } from '../../utils/useTrackedRequest'
import type { ConversationReply, ConversationRequest } from '../../../../shared/conversations'

type SuccessfulReply<Request extends ConversationRequest> = Extract<
  ConversationReply<Request['action']>,
  { ok: true }
>

export interface ConversationActionState {
  busy: boolean
  error: string | null
  /** Resolves with the reply, or with null when the request failed and `error` says why. */
  run: <Request extends ConversationRequest>(
    request: Request
  ) => Promise<SuccessfulReply<Request> | null>
}

/** Sends the Conversation requests of one control. */
export function useConversationAction(): ConversationActionState {
  const { busy, error, track } = useTrackedRequest()
  const run = useCallback<ConversationActionState['run']>(
    (request) => track(() => window.api.conversations.request(request)),
    [track]
  )
  return { busy, error, run }
}
