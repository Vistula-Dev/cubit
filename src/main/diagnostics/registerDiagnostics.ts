import { snapshotPublisher } from '../snapshotPublisher.ts'
import { dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import {
  diagnosticReplySchema,
  diagnosticRequestSchema,
  type DiagnosticReply
} from '../../shared/diagnostics.ts'
import { userMessage } from '../UserFacingError.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import type { DiagnosticService } from './DiagnosticService.ts'

export function registerDiagnostics(ipc: TrustedIpc, service: DiagnosticService): void {
  service.onChanged = snapshotPublisher(
    () => service.snapshot(),
    diagnosticReplySchema,
    (value) => ipc.broadcast('diagnostics:changed', value)
  )
  ipc.handle('diagnostics:request', async (input, window): Promise<DiagnosticReply> => {
    const { data: request } = diagnosticRequestSchema.safeParse(input)
    if (!request) return { ...service.snapshot(), ok: false, error: 'Invalid diagnostic request.' }
    try {
      service.rendererResponsive()
      if (request.action !== 'context') await service.collectUnexpectedShutdown()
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
              : await service.report(request.id)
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
    } catch (error) {
      return {
        ...service.snapshot(),
        ok: false,
        error: userMessage(
          error,
          'Diagnostic request could not be completed. Check local storage access and try again.'
        )
      }
    }
  })
}
