import { useCallback, useEffect, useState } from 'react'
import type { DiagnosticReply, DiagnosticRequest } from '../../../../shared/diagnostics'

export interface DiagnosticControls {
  reply: DiagnosticReply
  busy: boolean
  request: (input: DiagnosticRequest) => Promise<void>
}

const unavailable = (current: DiagnosticReply): DiagnosticReply => ({
  ...current,
  ok: false,
  error: 'Diagnostic controls are unavailable.'
})

export function useDiagnostics(): DiagnosticControls {
  const [reply, setReply] = useState<DiagnosticReply>({
    ok: true,
    reports: [],
    noticeCount: 0
  })
  const [busy, setBusy] = useState(false)
  const request = useCallback(async (input: DiagnosticRequest): Promise<void> => {
    setBusy(true)
    return await (async () => {
      setReply(await window.api.diagnostics.request(input))
    })()
      .catch(() => {
        setReply(unavailable)
      })
      .finally(() => {
        setBusy(false)
      })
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
          if (active) setReply(unavailable)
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
