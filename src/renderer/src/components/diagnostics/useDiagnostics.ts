import { useCallback, useSyncExternalStore, useState } from 'react'
import type { DiagnosticReply, DiagnosticRequest } from '../../../../shared/diagnostics'

import { snapshotStore } from '../../utils/snapshotStore'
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

const store = snapshotStore<DiagnosticReply>(
  { ok: true, reports: [], noticeCount: 0 },
  (listener) => window.api.diagnostics.onChanged(listener),
  () => window.api.diagnostics.request({ action: 'state' }),
  unavailable
)
export function useDiagnostics(): DiagnosticControls {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const request = useCallback(async (input: DiagnosticRequest): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.diagnostics.request(input)
      setError(result.ok ? null : result.error)
    } catch {
      setError('Diagnostic controls are unavailable.')
    } finally {
      setBusy(false)
    }
  }, [])
  return { reply: error ? { ...state, ok: false, error } : state, busy, request }
}
