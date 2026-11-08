import { BrowserWindow, dialog, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import { diagnosticRequestSchema } from '../../shared/diagnostics.ts'
import type { DiagnosticService } from './DiagnosticService.ts'

export function registerDiagnostics(
  service: DiagnosticService,
  trusted: (window: BrowserWindow, url: string) => boolean
): void {
  ipcMain.handle('diagnostics:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted diagnostic request.')
    try {
      const request = diagnosticRequestSchema.parse(input)
      service.rendererResponsive()
      switch (request.action) {
        case 'context':
          if (window.isFocused()) service.setContext(request.workItemId)
          break
        case 'error':
          await service.capture('app-error', request.message)
          break
        case 'acknowledge':
          await service.acknowledge()
          break
        case 'delete':
          await service.remove(request.id)
          break
        case 'export':
        case 'save': {
          const consent = await dialog.showMessageBox(window, {
            type: 'info',
            buttons: ['Save report', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            message: 'Review this report before sharing.',
            detail:
              'Credentials, email addresses, and local user paths are automatically redacted on a best-effort basis. Sensitive information may remain in text or code.'
          })
          if (consent.response !== 0) break
          const report =
            request.action === 'export'
              ? await service.exportWorkItem(request.workItemId)
              : service.report(request.id)
          const result = await dialog.showSaveDialog(window, {
            title: 'Save diagnostic report',
            defaultPath: `cubit-report-${report.capturedAt.slice(0, 10)}-${report.id}.json`,
            filters: [{ name: 'JSON report', extensions: ['json'] }]
          })
          if (!result.canceled && result.filePath)
            await writeFile(result.filePath, JSON.stringify(report, null, 2), {
              encoding: 'utf8',
              mode: 0o600
            })
          break
        }
      }
      return service.snapshot()
    } catch {
      return {
        ...service.snapshot(),
        error:
          'Diagnostic request could not be completed. Check local storage access and try again.'
      }
    }
  })
}
