import { useEffect } from 'react'

/** Tells diagnostics which Work Item the focused window shows. */
export function useReportDiagnosticContext(workItemId: string | undefined): void {
  useEffect(() => {
    const send = (): void => {
      if (workItemId && document.hasFocus())
        void window.api.diagnostics
          .request({ action: 'context', workItemId })
          .catch(() => undefined)
    }
    send()
    window.addEventListener('focus', send)
    return () => window.removeEventListener('focus', send)
  }, [workItemId])
}
