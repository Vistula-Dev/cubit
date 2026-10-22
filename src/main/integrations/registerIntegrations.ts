import { BrowserWindow, ipcMain } from 'electron'
import { GitHubService } from './github/GitHubService'
import { GitHubStore } from './github/GitHubStore'
import { GitHubClient } from './github/GitHubClient'
import type { ProjectService } from '../projects/ProjectService'
import type { PersistenceService } from '../persistence/PersistenceService'
import type { SettingsStore } from '../settings/SettingsStore'
import { githubRequestSchema } from '../../shared/integrations/github/contracts'
import { GitHubBranchPublication } from './github/GitHubBranchPublication'

export function registerIntegrations(
  directory: string,
  trusted: (window: BrowserWindow, url: string) => boolean,
  projects: ProjectService,
  persistence: PersistenceService,
  settings: SettingsStore,
  runActive: () => boolean
): void {
  const store = new GitHubStore(directory)
  const client = new GitHubClient()
  const publication = new GitHubBranchPublication(
    store,
    client,
    projects,
    persistence,
    undefined,
    () => settings.snapshot().settings['github.autoPublishBranches']
  )
  projects.setWorkspaceCreated((workItemId) => publication.workspaceCreated(workItemId))
  const github = new GitHubService(
    store,
    client,
    projects,
    persistence,
    undefined,
    runActive,
    (state) => {
      for (const window of BrowserWindow.getAllWindows())
        if (trusted(window, window.webContents.getURL()))
          window.webContents.send('workspace:projects-changed', { ok: true, ...state })
    },
    () => settings.snapshot().settings['github.pullRequestTarget']
  )
  ipcMain.handle('integrations:github', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted integration request.')
    const request = githubRequestSchema.safeParse(input)
    if (request.success && ['branchStatus', 'publishBranch'].includes(request.data.action))
      return publication.request(request.data)
    return github.request(input)
  })
}
