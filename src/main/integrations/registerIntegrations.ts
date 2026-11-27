import { GitHubIssuesService } from './github/GitHubIssuesService'
import { randomUUID } from 'node:crypto'
import type { ProviderManager } from '../providers/ProviderManager'
import { generatePullRequestSummaries } from './github/generatePullRequestSummaries'
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { ClickUpCredentials } from './clickup/ClickUpCredentials'
import { ClickUpClient } from './clickup/ClickUpClient'
import { ClickUpService } from './clickup/ClickUpService'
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
  providers: ProviderManager
): () => Promise<void> {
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
    () => providers.governedRunActive,
    (state) => {
      for (const window of BrowserWindow.getAllWindows())
        if (!window.isDestroyed() && trusted(window, window.webContents.getURL()))
          window.webContents.send('workspace:projects-changed', { ok: true, ...state })
    },
    () => settings.snapshot().settings['github.pullRequestTarget'],
    async (input) => {
      const reservation = randomUUID()
      providers.claimImplementationRun(reservation)
      try {
        return await generatePullRequestSummaries(
          {
            ...input,
            target:
              settings.snapshot().settings['git.pullRequestSummaryTarget'] ??
              input.target ??
              providers.defaultConversationTarget()
          },
          await projects.executionDirectory(input.projectId),
          (signal, target) => providers.connectConversation(signal, target)
        )
      } finally {
        providers.releaseImplementationRun(reservation)
      }
    },
    () => settings.snapshot().settings['git.removeAgentCredits']
  )
  projects.codeDependencyEvidence = (projectId, blockers) =>
    github.codeDependencyEvidence(projectId, blockers)
  const broadcast = (): void => {
    void projects
      .request({ action: 'state' })
      .then((reply) => {
        for (const window of BrowserWindow.getAllWindows())
          if (!window.isDestroyed() && trusted(window, window.webContents.getURL())) {
            window.webContents.send('workspace:projects-changed', reply)
            window.webContents.send('integrations:clickup-changed')
            window.webContents.send('integrations:github-issues-changed')
          }
      })
      .catch(() => undefined)
  }
  const credentials = new ClickUpCredentials(directory, safeStorage)
  const clickup = new ClickUpService(
    persistence,
    credentials,
    new ClickUpClient(() => credentials.token()),
    broadcast,
    async (item) => {
      const state = await store.read()
      const linked = state.workItems[item.id]
      const binding = state.projects[item.projectId]
      return linked?.projectId === item.projectId &&
        linked.repositoryId === binding?.repositoryId &&
        linked.cached?.headBranch === item.workspace?.branch
        ? (linked.cached?.url ?? null)
        : null
    }
  )
  const issues = new GitHubIssuesService(persistence, client, broadcast)
  projects.beforeWorkItemExecution = async (id) => {
    await clickup.checkExecution(id)
    await issues.checkExecution(id)
  }
  ipcMain.handle('integrations:github-issues', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted integration request.')
    return issues.request(input)
  })
  app.on('will-quit', () => {
    void clickup.close()
    void issues.close()
  })
  ipcMain.handle('integrations:clickup', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted integration request.')
    return clickup.request(input)
  })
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
  return async () => {
    await clickup.close()
    await issues.close()
  }
}
