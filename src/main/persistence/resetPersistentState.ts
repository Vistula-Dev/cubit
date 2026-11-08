import { rm } from 'node:fs/promises'
import { join } from 'node:path'

export async function resetPersistentState(userDataPath: string): Promise<void> {
  for (const name of [
    'persistence',
    'settings.json',
    'settings.json.tmp',
    'providers.json',
    'workspace-windows.json',
    'attachments',
    'diagnostics',
    'integrations'
  ]) {
    await rm(join(userDataPath, name), { recursive: true, force: true })
  }
}
