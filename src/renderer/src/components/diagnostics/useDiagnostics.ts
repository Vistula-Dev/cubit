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
  const [failure, setFailure] = useState<{ error: string; state: DiagnosticReply } | null>(null)
  const [busy, setBusy] = useState(false)
  const request = useCallback(async (input: DiagnosticRequest): Promise<void> => {
    const fail = (error: string): void => setFailure({ error, state: store.getSnapshot() })
    setBusy(true)
    return await (async () => {
      const result = await window.api.diagnostics.request(input)
      if (result.ok) setFailure(null)
      else fail(result.error)
    })()
      .catch(() => {
        fail('Diagnostic controls are unavailable.')
      })
      .finally(() => {
        setBusy(false)
      })
  }, [])
  // A newer snapshot reports whether the service still has a problem.
  const error = failure?.state === state ? failure.error : null
  return { reply: error ? { ...state, ok: false, error } : state, busy, request }
}
