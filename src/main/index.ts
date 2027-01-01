import { registerHistoryImport } from './historyImport/registerHistoryImport.ts'
import { app, BrowserWindow, dialog, nativeTheme, session, type Session } from 'electron'
import { release } from 'node:os'
import { join } from 'node:path'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { appUpdateRequestSchema, type AppUpdateReply } from '../shared/appUpdates.ts'
import { activeWorkRequestSchema, type ActiveWorkReply } from '../shared/activeWork.ts'
import { attentionRequestSchema, type AttentionReply } from '../shared/attention.ts'
import { editingRequestSchema } from '../shared/editing.ts'
import type { LiveDraftDocument } from '../shared/liveDrafts.ts'
import { ActiveWorkRegistry } from './activeWork/ActiveWorkRegistry.ts'
import { AgentRunSlot } from './AgentRunSlot.ts'
import { AppLifecycle } from './AppLifecycle.ts'
import { AttentionRegistry } from './attention/AttentionRegistry.ts'
import { permissionEntries } from './attention/permissionEntries.ts'
import { AppWindows } from './windows/AppWindows.ts'
import { registerConversations } from './conversations/registerConversations.ts'
import { DiagnosticService } from './diagnostics/DiagnosticService.ts'
import { registerDiagnostics } from './diagnostics/registerDiagnostics.ts'
import { DraftStore } from './drafts/DraftStore.ts'
import { LiveDrafts } from './drafts/LiveDrafts.ts'
import { registerDrafts, registerLiveDrafts } from './drafts/registerDrafts.ts'
import { registerIdeas } from './ideas/registerIdeas.ts'
import { registerIntegrations } from './integrations/registerIntegrations.ts'
import { OperationReceipts } from './operations/OperationReceipts.ts'
import { registerOperations } from './operations/registerOperations.ts'
import { broadcastSavedState } from './persistence/broadcastSavedState.ts'
import { PersistenceService } from './persistence/PersistenceService.ts'
import { persistenceFailure } from './persistence/SavedState.ts'
import { resetPersistentState } from './persistence/resetPersistentState.ts'
import { PerformanceTracker } from './performance/PerformanceTracker.ts'
import { registerPerformance } from './performance/registerPerformance.ts'
import { ProjectService, type ProjectHooks } from './projects/ProjectService.ts'
import { connectProviders, registerProviders } from './providers/registerProviders.ts'
import { setGitObserver } from './repository/git.ts'
import { executeContextMenu } from './windows/registerSpellchecking.ts'
import type { WorkspaceToolsService } from './repository/WorkspaceToolsService.ts'
import { registerSettings } from './settings/registerSettings.ts'
import { SettingsStore } from './settings/SettingsStore.ts'
import { TerminalService, type TerminalTarget } from './terminal/TerminalService.ts'
import { TrustedIpc } from './TrustedIpc.ts'
import { AppUpdater } from './updates/AppUpdater.ts'
import { reportUnexpectedError, reportUnexpectedErrors, userMessage } from './UserFacingError.ts'
import { WorkbenchWindows } from './windows/WorkbenchWindows.ts'

app.setName('Cubit')
app.setPath(
  'userData',
  app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), 'cubit')
)

let diagnostics: DiagnosticService | undefined
let lifecycle: AppLifecycle | undefined

function confirmStoppingRun(window?: BrowserWindow): boolean {
  const options = {
    type: 'warning' as const,
    buttons: ['Keep working', 'Stop Run and close'],
    defaultId: 0,
    cancelId: 0,
    message: 'An Implementation Run is active.',
    detail: 'Closing will end the Run and save any partial activity.'
  }
  return (
    (window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 1
  )
}

/** The web permissions the interface uses. Everything else is denied. */
const allowedPermissions = new Set<string>([
  'clipboard-sanitized-write',
  'clipboard-read',
  'local-fonts'
])

function restrictPermissions(target: Session): void {
  target.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(allowedPermissions.has(permission))
  )
  target.setPermissionCheckHandler((_contents, permission) => allowedPermissions.has(permission))
}

async function startDiagnostics(
  directory: string,
  persistence: PersistenceService,
  workspaceDirectory: (projectId: string, workItemId: string | null) => Promise<string>,
  performance: PerformanceTracker
): Promise<DiagnosticService> {
  const service = new DiagnosticService(
    directory,
    persistence,
    workspaceDirectory,
    {
      version: app.getVersion(),
      electron: process.versions.electron,
      platform: `${process.platform} ${release()} ${process.arch}`
    },
    () => performance.snapshot()
  )
  await service.initialize({ deferUnexpectedShutdown: true })
  process.on('uncaughtExceptionMonitor', (error) => service.captureFatal(error))
  const capture = (error: unknown): void => {
    void service.capture(
      'app-error',
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    )
    console.error('Unexpected application error:', error)
  }
  process.on('unhandledRejection', capture)
  reportUnexpectedErrors(capture)
  return service
}

/** Live drafts name their saved record and are deleted with it. */
function createLiveDrafts(
  drafts: DraftStore,
  persistence: PersistenceService,
  ipc: TrustedIpc
): LiveDrafts {
  const liveDrafts = new LiveDrafts(
    drafts,
    async ({ kind, id }) => {
      if (kind === 'message') {
        const title = await persistence.loadConversationTitle(id)
        if (!title.ok) throw persistenceFailure(title.error)
        return title.value ?? null
      }
      const item = await persistence.loadItem(id)
      if (!item.ok) throw persistenceFailure(item.error)
      return item.value?.name ?? null
    },
    (draft) => ipc.broadcast('live-drafts:changed', draft)
  )
  const removeDeleted = (
    kind: LiveDraftDocument['kind'],
    records: { id: string }[],
    previous: { id: string }[]
  ): void => {
    if (records === previous) return
    const kept = new Set(records.map(({ id }) => id))
    for (const { id } of previous)
      if (!kept.has(id)) void liveDrafts.remove({ kind, id }).catch(reportUnexpectedError)
  }
  persistence.onSaved(({ workItems, conversations }, previous) => {
    removeDeleted('workItem', workItems, previous.workItems)
    removeDeleted('message', conversations, previous.conversations)
  })
  return liveDrafts
}

async function start(): Promise<void> {
  const performanceTracker = new PerformanceTracker()
  performanceTracker.markStartup('appReady')
  setGitObserver((subcommand, durationMs) => {
    performanceTracker.increment('git.spawn')
    performanceTracker.recordMain('git', `git.${subcommand}`, durationMs)
  })
  electronApp.setAppUserModelId('com.cubit.app')
  restrictPermissions(session.defaultSession)
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  const directory = app.getPath('userData')
  const persistence = new PersistenceService(directory, join(__dirname, 'persistence-worker.js'), {
    performance: performanceTracker
  })
  const projects = new ProjectService(persistence)
  const workspaceDirectory = async (
    projectId: string,
    workItemId: string | null
  ): Promise<string> => (await projects.supportingDirectory(projectId, workItemId)).path
  diagnostics = await startDiagnostics(
    directory,
    persistence,
    workspaceDirectory,
    performanceTracker
  )
  performanceTracker.markStartup('diagnosticsInitialized')

  const windows = new AppWindows({
    onMainClose: (event, window) => lifecycle?.beforeMainWindowClose(event, window),
    onMainWindowReadyToShow: () => performanceTracker.markStartup('windowReadyToShow'),
    onRendererGone: (details, floating, windowId) => {
      if (!lifecycle?.closing && details.reason !== 'clean-exit')
        void diagnostics?.capture(
          'renderer-crash',
          `Renderer process exited: ${details.reason}; exit code ${details.exitCode}.`
        )
      terminals.closeWindow(windowId)
      if (!floating) void providers.stopAll()
    }
  })
  const ipc = new TrustedIpc(windows.trusted, performanceTracker)
  broadcastSavedState(ipc, persistence)
  const attention = new AttentionRegistry((snapshot) =>
    ipc.broadcast('attention:changed', snapshot)
  )
  persistence.onSaved(() => attention.changed())

  const settings = new SettingsStore(directory)
  const drafts = new DraftStore(directory)
  const liveDrafts = createLiveDrafts(drafts, persistence, ipc)
  await settings.load()
  nativeTheme.themeSource = settings.snapshot().settings['appearance.theme']
  settings.subscribe(({ settings }) => {
    if (nativeTheme.themeSource !== settings['appearance.theme'])
      nativeTheme.themeSource = settings['appearance.theme']
  })
  const colorScheme = (): 'light' | 'dark' => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
  ipc.handle('settings:colorScheme', colorScheme)
  nativeTheme.on('updated', () => ipc.broadcast('settings:colorSchemeChanged', colorScheme()))
  performanceTracker.markStartup('settingsLoaded')
  const activeWork = new ActiveWorkRegistry((work) => ipc.broadcast('active-work:changed', work))
  const runs = new AgentRunSlot(
    () => settings.snapshot().settings['agents.maxConcurrentRuns'],
    {
      project: (id) =>
        persistence.cachedState()?.projects.find((project) => project.id === id)?.name,
      workItem: (id) => persistence.cachedState()?.workItems.find((item) => item.id === id)?.name
    },
    activeWork.changed
  )
  activeWork.addSource(() => runs.activeWork())
  const providers = await registerProviders(
    ipc,
    directory,
    settings,
    runs,
    activeWork,
    performanceTracker
  )
  performanceTracker.markStartup('providersRegistered')
  const operations = new OperationReceipts(directory)
  const services = {
    ipc,
    directory,
    persistence,
    projects,
    settings,
    providers,
    runs,
    activeWork,
    operations
  }
  registerHistoryImport(services)
  const integrations = registerIntegrations(services)
  const conversations = await registerConversations(
    services,
    () => attention.changed(),
    integrations.hasPullRequestConflict,
    integrations.verifyPullRequestConnection
  )
  attention.addSource(permissionEntries(conversations))
  performanceTracker.markStartup('conversationsRegistered')
  const ideas = registerIdeas(services, conversations)
  providers.connect({
    conversationActive: () => conversations.hasActiveTurn(),
    codexExited: () => {
      void ideas.generation.codexExited()
      void conversations.codexExited()
    }
  })
  projects.connect({
    ...integrations.projectHooks,
    conversationActive: (projectId) => conversations.hasActiveTurn(projectId) || runs.active,
    projectDeleted: (projectId) => {
      conversations.projectDeleted(projectId)
      attention.changed()
    },
    workItemDeleted: (workItemId) => {
      conversations.workItemDeleted(workItemId)
      attention.changed()
    }
  } satisfies ProjectHooks)
  settings.connect(providers.settingsHooks)

  const terminals = new TerminalService(({ projectId, workItemId }) =>
    workspaceDirectory(projectId, workItemId)
  )
  const updater = new AppUpdater((state) => ipc.broadcast('app-updates:state', state))
  const workbenchWindows = new WorkbenchWindows(directory, ipc, windows.create)
  lifecycle = new AppLifecycle({
    runActive: () => runs.active,
    confirmStoppingRun,
    closeTerminals: () => terminals.closeAll(),
    closeIntegrations: () => integrations.close(),
    stopAgents: async () => {
      runs.close()
      conversations.expectEnd('quit')
      await ideas.generation.cancelAll()
      // Finished Turns may still be saving versions through the provider.
      await conversations.flush('quit')
      await providers.shutdown()
      await persistence.flush()
      await liveDrafts.flush()
      await operations.flush()
      await drafts.flush()
    },
    preserveWindows: () => workbenchWindows.preserveForQuit(),
    closeSettings: () => settings.close(),
    closeDiagnostics: async () => diagnostics?.closeClean(),
    resetSavedData: async () => {
      await session.defaultSession.clearStorageData()
      await resetPersistentState(directory)
    },
    relaunch: () => {
      app.relaunch()
      app.exit(0)
    },
    quit: () => app.quit(),
    installUpdate: () => updater.install()
  })
  let draftsWritten = false
  app.on('will-quit', (event) => {
    settings.close()
    if (draftsWritten) return
    // Closing windows send their last typing, which must reach the disk before the process ends.
    event.preventDefault()
    void liveDrafts.flush().finally(() => {
      draftsWritten = true
      // Electron ignores a quit requested while it still handles this event.
      setImmediate(() => app.quit())
    })
  })

  registerDiagnostics(ipc, diagnostics)
  registerOperations(ipc, operations)
  registerDrafts(ipc, drafts)
  registerLiveDrafts(ipc, liveDrafts, () => lifecycle?.closing ?? false)
  registerPerformance(ipc, performanceTracker)
  registerSettings(ipc, settings, () => lifecycle!.reset())
  registerWorkspaceRequests(ipc, projects, terminals, updater, attention)
  ipc.handle('active-work:request', (input): ActiveWorkReply =>
    activeWorkRequestSchema.safeParse(input).success
      ? { ok: true, work: activeWork.snapshot() }
      : { ok: false, error: 'Invalid active work request.' }
  )
  await diagnostics.watch()
  settings.watch()

  const mainWindow = windows.create()
  workbenchWindows.registerMainWindow(mainWindow)
  performanceTracker.markStartup('windowCreated')
  windows.reopenOnActivate((window) => workbenchWindows.registerMainWindow(window))
  let deferredStarted = false
  const startDeferredWork = (): void => {
    if (deferredStarted) return
    deferredStarted = true
    updater.start()
    void diagnostics?.collectUnexpectedShutdown()
  }
  mainWindow.once('ready-to-show', startDeferredWork)
  void connectProviders(providers).catch(() => undefined)
  await workbenchWindows.initialize().catch((error: unknown) => {
    dialog.showErrorBox(
      'Workspace windows could not be restored',
      userMessage(error, 'Could not restore floating windows.')
    )
  })
}

/** Registers the requests that need nothing beyond one service. */
function registerWorkspaceRequests(
  ipc: TrustedIpc,
  projects: ProjectService,
  terminals: TerminalService,
  updater: AppUpdater,
  attention: AttentionRegistry
): void {
  ipc.handle('attention:request', async (input): Promise<AttentionReply> => {
    const parsed = attentionRequestSchema.safeParse(input)
    if (!parsed.success)
      return { ok: false, error: 'Invalid attention request.', entries: [], incomplete: false }
    const snapshot = await attention.snapshot()
    return { ok: true, ...snapshot }
  })
  let workspaceTools: Promise<WorkspaceToolsService> | undefined
  ipc.handle('workspace-tools:request', async (input) => {
    workspaceTools ??= import('./repository/WorkspaceToolsService.ts').then(
      ({ WorkspaceToolsService }) =>
        new WorkspaceToolsService((projectId, workItemId) =>
          projects.supportingDirectory(projectId, workItemId)
        )
    )
    return (await workspaceTools).request(input)
  })
  ipc.handle('projects:request', (input) => projects.request(input))
  ipc.handle('projects:select-repository', async (_input, window) => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      title: 'Choose repository folder'
    })
    return result.canceled ? null : result.filePaths[0]
  })
  const terminalTargets = new WeakMap<BrowserWindow, TerminalTarget>()
  const terminalTarget = (window: BrowserWindow): TerminalTarget => {
    let target = terminalTargets.get(window)
    if (!target) {
      target = {
        windowId: window.id,
        sendSessions: (sessions) => ipc.send(window, 'terminal:sessions', sessions),
        send: (event) => ipc.send(window, 'terminal:event', event),
        isDestroyed: () => window.isDestroyed() || window.webContents.isDestroyed(),
        onDestroyed: (listener) => {
          const { webContents } = window
          if (window.isDestroyed() || webContents.isDestroyed()) {
            listener()
            return () => undefined
          }
          webContents.once('destroyed', listener)
          return () => webContents.removeListener('destroyed', listener)
        }
      }
      terminalTargets.set(window, target)
    }
    return target
  }
  ipc.handle('terminal:request', (input, window) =>
    terminals.request(input, terminalTarget(window))
  )
  ipc.handle('editing:execute', (input, { webContents }) => {
    const request = editingRequestSchema.parse(input)
    if (request.action === 'command') return webContents[request.command]()
    return executeContextMenu(webContents, request)
  })
  ipc.handle('app-updates:request', async (input): Promise<AppUpdateReply> => {
    const { data: request } = appUpdateRequestSchema.safeParse(input)
    if (!request) return { ok: false, error: 'Invalid update request.', state: updater.snapshot }
    if (request.action === 'install') {
      if (!updater.downloaded)
        return { ok: false, error: 'No update is ready to install.', state: updater.snapshot }
      lifecycle?.installUpdate()
    }
    if (request.action === 'check') await updater.check()
    return { ok: true, state: updater.snapshot }
  })
}

app
  .whenReady()
  .then(start)
  .catch(async (error: unknown) => {
    dialog.showErrorBox(
      'Cubit could not start',
      userMessage(error, 'An unexpected error occurred during startup.')
    )
    await diagnostics?.closeClean().catch(() => undefined)
    app.exit(1)
  })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (lifecycle) {
    lifecycle.beforeQuit(event, BrowserWindow.getFocusedWindow() ?? undefined)
  } else if (diagnostics) {
    // Quitting during startup still ends the session cleanly, so it is not reported as a crash.
    event.preventDefault()
    void diagnostics.closeClean().finally(() => app.exit(0))
  }
})
