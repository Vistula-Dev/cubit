import { useCallback, useEffect, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type { ProviderRequest, ProviderStatus } from '../../../../shared/providers'

export interface ProviderStatuses {
  statuses: ProviderStatus[]
  error: string | null
  /** Sends a provider request and shows the statuses and error it returns. */
  send: (request: ProviderRequest) => Promise<void>
}

/** Polls provider status while enabled. The main process does not announce its changes. */
export function useProviderStatuses(enabled = true): ProviderStatuses {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const request = useCallback(async (input: ProviderRequest): Promise<string | null> => {
    try {
      const reply = await window.api.providers.request(input)
      setStatuses(reply.statuses)
      return replyError(reply)
    } catch {
      return 'Provider controls are unavailable. Open this application in Electron.'
    }
  }, [])
  const send = useCallback(
    async (input: ProviderRequest): Promise<void> => setError(await request(input)),
    [request]
  )
  useEffect(() => {
    if (!enabled) return
    // A poll must not clear the error of the last command.
    const poll = (): void => void request({ action: 'state' }).then(setPollError)
    const initial = setTimeout(poll, 0)
    const timer = setInterval(poll, 1000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [enabled, request])
  return { statuses, error: error ?? pollError, send }
}
