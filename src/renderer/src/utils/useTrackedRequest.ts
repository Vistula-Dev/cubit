import { useCallback, useState } from 'react'

interface Failure {
  ok: false
  error: string
}

/** Shown when the main process did not answer at all. Every other failure says why. */
export const unavailableMessage = 'Cubit did not answer. Restart Cubit and retry.'

export interface TrackedRequest {
  busy: boolean
  error: string | null
  /** Resolves with the reply, or with null when the request failed and `error` says why. */
  track: <Reply extends { ok: true } | Failure>(
    request: () => Promise<Reply>
  ) => Promise<Extract<Reply, { ok: true }> | null>
}

/** Shows the progress and failure of the requests that one control sends. */
export function useTrackedRequest(): TrackedRequest {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const track = useCallback<TrackedRequest['track']>(
    async <Reply extends { ok: true } | Failure>(request: () => Promise<Reply>) => {
      setBusy(true)
      setError(null)
      return await (async () => {
        const reply = await request()
        if (reply.ok) return reply as Extract<Reply, { ok: true }>
        setError(reply.error)
        return null
      })()
        .catch(() => {
          setError(unavailableMessage)
          return null
        })
        .finally(() => setBusy(false))
    },
    []
  )
  return { busy, error, track }
}
