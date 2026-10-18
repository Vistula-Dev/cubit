import { BrowserWindow, ipcMain, shell } from 'electron'
import { settingsRequestSchema } from '../../shared/settings.ts'
import type { SettingsStore } from './SettingsStore.ts'

export function registerSettings(
  store: SettingsStore,
  trusted: (window: BrowserWindow, url: string) => boolean,
  resetAll: () => Promise<void>
): void {
  store.subscribe((reply) => {
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed() && trusted(window, window.webContents.getURL()))
        window.webContents.send('settings:changed', reply)
  })
  ipcMain.handle('settings:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted settings request.')
    try {
      const request = settingsRequestSchema.parse(input)
      switch (request.action) {
        case 'resetAll':
          await resetAll()
          break
        case 'read':
          await store.refresh()
          break
        case 'patch':
          await store.patch(request.patch)
          break
        case 'write':
          await store.write(request.text, request.expectedText)
          break
        case 'migrateSidebar':
          await store.migrateSidebar(request.grouped, request.split)
          break
        case 'openFile': {
          const error = await shell.openPath(store.path)
          if (error)
            throw new Error(
              'Could not open settings.json. Use the JSON editor in Settings instead.'
            )
          break
        }
      }
      return store.snapshot()
    } catch (error) {
      return {
        ...store.snapshot(),
        error: error instanceof Error ? error.message : 'Settings could not be saved.'
      }
    }
  })
}
