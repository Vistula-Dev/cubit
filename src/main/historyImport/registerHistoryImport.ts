import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AppServices } from '../AppServices.ts'
import { HistoryImportService } from './HistoryImportService.ts'

export function registerHistoryImport({ ipc, providers, persistence }: AppServices): void {
  const scans = new Map<number, AbortController>()
  ipc.handle('history:cancel', (_, window) => scans.get(window.id)?.abort())
  ipc.handle('history:scan', async (_, window) => {
    const id = window.id
    scans.get(id)?.abort()
    const controller = new AbortController()
    scans.set(id, controller)
    const cancel = (): void => controller.abort()
    window.once('closed', cancel)
    try {
      const state = await persistence.load()
      if (!state.ok) throw new Error('Cannot load Cubit sessions')
      const excluded = new Set(
        state.value.conversations.flatMap((c) => (c.provider.threadId ? [c.provider.threadId] : []))
      )
      return await new HistoryImportService().scan(
        {
          excluded,
          workspace: persistence.workspaceRoot,
          claude:
            providers.historyHome('claude') ||
            process.env.CLAUDE_CONFIG_DIR ||
            join(homedir(), '.claude'),
          codex:
            providers.historyHome('codex') || process.env.CODEX_HOME || join(homedir(), '.codex')
        },
        controller.signal,
        (processed) => window.webContents.send('history:progress', processed)
      )
    } finally {
      window.removeListener('closed', cancel)
      if (scans.get(id) === controller) scans.delete(id)
    }
  })
}
