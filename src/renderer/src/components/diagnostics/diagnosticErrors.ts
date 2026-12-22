/** Observe failures without swallowing normal browser errors. */
export function installDiagnosticErrors(): void {
  const report = (value: unknown): void => {
    const message = value instanceof Error ? (value.stack ?? value.message) : String(value)
    void window.api.diagnostics
      .request({
        action: 'error',
        message:
          message.length > 20_000
            ? 'Unexpected renderer error (details omitted: size limit).'
            : message || 'Unexpected renderer error.'
      })
      .catch(() => undefined)
  }
  window.addEventListener('error', (event) => report(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event) => report(event.reason))
}
