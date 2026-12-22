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
  const send = useCallback(async (request: ProviderRequest): Promise<void> => {
    try {
      const reply = await window.api.providers.request(request)
      setStatuses(reply.statuses)
      setError(replyError(reply))
    } catch {
      setError('Provider controls are unavailable. Open this application in Electron.')
    }
  }, [])
  useEffect(() => {
    if (!enabled) return
    const initial = setTimeout(() => void send({ action: 'status' }), 0)
    const timer = setInterval(() => void send({ action: 'status' }), 1000)
    return () => {
      clearTimeout(initial)
      clearInterval(timer)
    }
  }, [enabled, send])
  return { statuses, error, send }
}
