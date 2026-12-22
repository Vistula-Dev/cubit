import { useCallback, useState } from 'react'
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(
    async <Request extends ConversationRequest>(
      request: Request
    ): Promise<SuccessfulReply<Request> | null> => {
      setBusy(true)
      setError(null)
      try {
        const reply = await window.api.conversations.request(request)
        if (reply.ok) return reply as SuccessfulReply<Request>
        setError(reply.error)
      } catch {
        setError('Conversation controls are unavailable. Restart Cubit and retry.')
      } finally {
        setBusy(false)
      }
      return null
    },
    []
  )
  return { busy, error, run }
}
