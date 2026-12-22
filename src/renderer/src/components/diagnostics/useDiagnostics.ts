import { useCallback, useEffect, useState } from 'react'
import type { DiagnosticReply, DiagnosticRequest } from '../../../../shared/diagnostics'

export interface DiagnosticControls {
  reply: DiagnosticReply
  busy: boolean
  request: (input: DiagnosticRequest) => Promise<void>
}

export function useDiagnostics(): DiagnosticControls {
  const [reply, setReply] = useState<DiagnosticReply>({
    reports: [],
    noticeCount: 0,
    error: null
  })
  const [busy, setBusy] = useState(false)
  const request = useCallback(async (input: DiagnosticRequest): Promise<void> => {
    setBusy(true)
    try {
      setReply(await window.api.diagnostics.request(input))
    } catch {
      setReply((current) => ({ ...current, error: 'Diagnostic controls are unavailable.' }))
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    let active = true
    const refresh = (): void => {
      void window.api.diagnostics
        .request({ action: 'state' })
        .then((next) => {
          if (active) setReply(next)
        })
        .catch(() => {
          if (active)
            setReply((current) => ({ ...current, error: 'Diagnostic controls are unavailable.' }))
        })
    }
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])
  return { reply, busy, request }
}
