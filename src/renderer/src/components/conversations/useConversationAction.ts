import { useCallback } from 'react'
import { unavailableMessage, useTrackedRequest } from '../../utils/useTrackedRequest'
import { replyError } from '../../../../shared/actionReply'
import type { ReportError } from './useConversation'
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

/**
 * Sends the Conversation requests of one control. A control with `onError` leaves showing its
 * failures to the receiver.
 */
export function useConversationAction(onError?: ReportError): ConversationActionState {
  const { busy, error, track } = useTrackedRequest()
  const run = useCallback<ConversationActionState['run']>(
    (request) =>
      track(async () => {
        onError?.(null)
        const reply = await window.api.conversations
          .request(request)
          .catch(() => ({ ok: false, error: unavailableMessage }) as const)
        onError?.(replyError(reply))
        return reply
      }),
    [track, onError]
  )
  return { busy, error, run }
}
