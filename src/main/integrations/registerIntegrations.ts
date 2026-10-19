import { BrowserWindow, ipcMain } from 'electron'
import { GitHubService } from './github/GitHubService'
import { GitHubStore } from './github/GitHubStore'
import { GitHubClient } from './github/GitHubClient'
import type { ProjectService } from '../projects/ProjectService'
import type { PersistenceService } from '../persistence/PersistenceService'

export function registerIntegrations(
  directory: string,
  trusted: (window: BrowserWindow, url: string) => boolean,
  projects: ProjectService,
  persistence: PersistenceService,
  runActive: () => boolean
): void {
  const github = new GitHubService(
    new GitHubStore(directory),
    new GitHubClient(),
    projects,
    persistence,
    undefined,
    runActive
  )
  ipcMain.handle('integrations:github', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted integration request.')
    return github.request(input)
  })
}
