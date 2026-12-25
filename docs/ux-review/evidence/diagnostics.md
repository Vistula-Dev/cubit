# Interaction evidence · diagnostics

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## DiagnosticExport.tsx

[Open source](../../../src/renderer/src/components/diagnostics/DiagnosticExport.tsx)

- [L10](../../../src/renderer/src/components/diagnostics/DiagnosticExport.tsx#L10) `FieldAction "Export Work Item debug report"` `disabled {busy}` `onClick {() => void track(() => window.api.diagnostics.request({ action: 'export', workItemId })) }`
- [L14](../../../src/renderer/src/components/diagnostics/DiagnosticExport.tsx#L14) `window.api.diagnostics.request action: 'export'`

## DiagnosticNotice.tsx

[Open source](../../../src/renderer/src/components/diagnostics/DiagnosticNotice.tsx)

- [L36](../../../src/renderer/src/components/diagnostics/DiagnosticNotice.tsx#L36) `GlobalNotice` `onDismiss {reply.noticeCount > 0 ? () => void request({ action: 'acknowledge' }) : undefined}`
- [L40](../../../src/renderer/src/components/diagnostics/DiagnosticNotice.tsx#L40) `FieldAction "Open Diagnostics"` `onClick {() => { window.dispatchEvent(new Event('open-diagnostics-settings')) void request({ action: 'acknowledge' }) }}`

## DiagnosticsContent.tsx

[Open source](../../../src/renderer/src/components/diagnostics/DiagnosticsContent.tsx)

- [L16](../../../src/renderer/src/components/diagnostics/DiagnosticsContent.tsx#L16) `FieldAction "Save diagnostic report"` `disabled {controls.busy}` `onClick {() => void controls.request({ action: 'save', id: report.id })}`
- [L23](../../../src/renderer/src/components/diagnostics/DiagnosticsContent.tsx#L23) `FieldAction "Delete diagnostic report"` `disabled {controls.busy}` `onClick {() => void controls.request({ action: 'delete', id: report.id })}`

## diagnosticErrors.ts

[Open source](../../../src/renderer/src/components/diagnostics/diagnosticErrors.ts)

- [L5](../../../src/renderer/src/components/diagnostics/diagnosticErrors.ts#L5) `window.api.diagnostics .request action: 'error'`
- [L15](../../../src/renderer/src/components/diagnostics/diagnosticErrors.ts#L15) `window.addEventListener 'error'`
- [L16](../../../src/renderer/src/components/diagnostics/diagnosticErrors.ts#L16) `window.addEventListener 'unhandledrejection'`

## useDiagnostics.ts

[Open source](../../../src/renderer/src/components/diagnostics/useDiagnostics.ts)

- [L19](../../../src/renderer/src/components/diagnostics/useDiagnostics.ts#L19) `window.api.diagnostics.onChanged`
- [L20](../../../src/renderer/src/components/diagnostics/useDiagnostics.ts#L20) `window.api.diagnostics.request action: 'state'`
- [L31](../../../src/renderer/src/components/diagnostics/useDiagnostics.ts#L31) `window.api.diagnostics.request`

## useReportDiagnosticContext.ts

[Open source](../../../src/renderer/src/components/diagnostics/useReportDiagnosticContext.ts)

- [L8](../../../src/renderer/src/components/diagnostics/useReportDiagnosticContext.ts#L8) `window.api.diagnostics .request action: 'context'`
- [L13](../../../src/renderer/src/components/diagnostics/useReportDiagnosticContext.ts#L13) `window.addEventListener 'focus'`
