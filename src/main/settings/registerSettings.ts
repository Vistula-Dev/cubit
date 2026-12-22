import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { shell } from 'electron'
import { settingsRequestSchema } from '../../shared/settings.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import type { SettingsStore } from './SettingsStore.ts'

export function registerSettings(
  ipc: TrustedIpc,
  store: SettingsStore,
  resetAll: () => Promise<void>
): void {
  store.subscribe((reply) => ipc.broadcast('settings:changed', reply))
  ipc.handle('settings:request', async (input) => {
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
        case 'openFile': {
          const error = await shell.openPath(store.path)
          if (error)
            throw new UserFacingError(
              'Could not open settings.json. Use the JSON editor in Settings instead.'
            )
          break
        }
      }
      return store.snapshot()
    } catch (error) {
      return {
        ...store.snapshot(),
        error: userMessage(error, 'Settings could not be saved.')
      }
    }
  })
}
