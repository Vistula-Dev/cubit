import { app, dialog, shell, BrowserWindow, ipcMain, nativeTheme, session } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'node:url'
import { release } from 'node:os'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/favicon.png?asset'
import { registerProviders } from './providers/ipc'
import type { ProviderManager } from './providers/ProviderManager'
import { PersistenceService } from './persistence/PersistenceService'
import { ProjectService } from './projects/ProjectService'
import { TerminalService } from './terminal/TerminalService'
import { WorkspaceToolsService } from './repository/WorkspaceToolsService'
import { registerWorkspaceBrowser } from './repository/registerWorkspaceBrowser'
import { WorkspaceWindows } from './WorkspaceWindows'
import type { WorkspaceWindowRequest } from '../shared/workspaceWindows'
import { projectRequestSchema } from '../shared/projects'
import { SettingsStore } from './settings/SettingsStore'
import { registerSettings } from './settings/registerSettings'
import { providerIds } from '../shared/providers'
import { resetPersistentState } from './persistence/resetPersistentState'
import { registerIntegrations } from './integrations/registerIntegrations'
import { DiagnosticService } from './diagnostics/DiagnosticService'
import { registerDiagnostics } from './diagnostics/registerDiagnostics'
import { editingRequestSchema } from '../shared/editing'
import { executeContextMenu, registerSpellchecking } from './registerSpellchecking'
import { AppUpdater } from './updates/AppUpdater'
import { appUpdateRequestSchema } from '../shared/appUpdates'

app.setName('Cubit')
app.setPath(
  'userData',
  app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), 'cubit')
)

const rendererUrl = new URL(
  is.dev && process.env['ELECTRON_RENDERER_URL']
    ? process.env['ELECTRON_RENDERER_URL']
    : pathToFileURL(join(__dirname, '../renderer/index.html')).href
).href
let providers: ProviderManager | undefined
let quitting = false
let shutdownStarted = false
let closeConfirmed = false
let terminals: TerminalService | undefined
let workspaceWindows: WorkspaceWindows | undefined
let closeIntegrations: (() => Promise<void>) | undefined
let diagnostics: DiagnosticService | undefined
let updater: AppUpdater | undefined
let installUpdateOnQuit = false
const windowUrls = new Map<number, string>()

interface TitleBarColors {
  color: string
  symbolColor: string
}

function confirmGovernedClose(window?: BrowserWindow): boolean {
  if (closeConfirmed || !providers?.governedRunActive) return true
  const options = {
    type: 'warning' as const,
    buttons: ['Keep working', 'Stop Run and close'],
    defaultId: 0,
    cancelId: 0,
    message: 'An Implementation Run is active.',
    detail: 'Closing will end the Run and save any partial activity.'
  }
  const confirmed =
    (window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 1
  if (confirmed) closeConfirmed = true
  return confirmed
}

function createWindow(workspace?: WorkspaceWindowRequest): BrowserWindow {
  const url = workspace ? `${rendererUrl}#workspace=${workspace.id}` : rendererUrl
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    minWidth: 400,
    minHeight: 300,
    ...workspace?.bounds,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    ...(process.platform !== 'darwin' ? { titleBarOverlay: true } : {}),
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })
  windowUrls.set(mainWindow.id, url)
  mainWindow.on('closed', () => windowUrls.delete(mainWindow.id))

  registerSpellchecking(mainWindow.webContents)
  registerWorkspaceBrowser(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })
  mainWindow.on('close', (event) => {
    if (workspace) return
    if (quitting || !providers?.governedRunActive) return
    event.preventDefault()
    if (confirmGovernedClose(mainWindow)) app.quit()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== windowUrls.get(mainWindow.id)) event.preventDefault()
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (!quitting && !shutdownStarted && details.reason !== 'clean-exit')
      void diagnostics?.capture(
        'renderer-crash',
        `Renderer process exited: ${details.reason}; exit code ${details.exitCode}.`
      )
    if (!workspace) {
      void providers?.stopAll()
      terminals?.closeAll()
    }
  })
  if (process.platform !== 'darwin')
    mainWindow.webContents.on('did-finish-load', () => {
      void mainWindow.webContents
        .executeJavaScript(
          `(() => {
          const style = getComputedStyle(document.documentElement)
          return {
            color: style.getPropertyValue('--color-background-secondary').trim(),
            symbolColor: style.getPropertyValue('--color-foreground-secondary').trim()
          }
        })()`
        )
        .then((colors: TitleBarColors) => {
          if (!mainWindow.isDestroyed() && colors.color && colors.symbolColor)
            mainWindow.setTitleBarOverlay({ ...colors, height: 36 })
        })
        .catch(() => undefined)
    })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(url)
  } else {
    mainWindow.loadFile(
      join(__dirname, '../renderer/index.html'),
      workspace ? { hash: `workspace=${workspace.id}` } : {}
    )
  }
  return mainWindow
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark'
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.cubit.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const persistence = new PersistenceService(app.getPath('userData'))
  const projects = new ProjectService(persistence)
  const trusted = (window: BrowserWindow, url: string): boolean => url === windowUrls.get(window.id)
  diagnostics = new DiagnosticService(
    app.getPath('userData'),
    persistence,
    async (projectId, workItemId) =>
      (await projects.supportingDirectory(projectId, workItemId)).path,
    {
      version: app.getVersion(),
      electron: process.versions.electron,
      platform: `${process.platform} ${release()} ${process.arch}`
    }
  )
  await diagnostics.initialize()
  registerDiagnostics(diagnostics, trusted)
  process.on('uncaughtExceptionMonitor', (error) => diagnostics?.captureFatal(error))
  process.on('unhandledRejection', (error: unknown) => {
    void diagnostics?.capture(
      'app-error',
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    )
    console.error('Unhandled application error:', error)
  })
  ipcMain.handle('editing:execute', (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted editing request.')
    const action = editingRequestSchema.parse(input)
    if (typeof action === 'string') event.sender[action]()
    else return executeContextMenu(event.sender, action)
  })
  const settings = new SettingsStore(app.getPath('userData'))
  await settings.load()
  registerSettings(settings, trusted, async () => {
    if (shutdownStarted) throw new Error('The application is already shutting down.')
    if (providers?.governedRunActive)
      throw new Error('Stop the active Implementation Run before resetting saved data.')
    shutdownStarted = true
    try {
      terminals?.closeAll()
      await closeIntegrations?.()
      await providers?.shutdown()
      settings.close()
      await diagnostics?.closeClean()
      await session.defaultSession.clearStorageData()
      await resetPersistentState(app.getPath('userData'))
      app.relaunch()
      app.exit(0)
    } catch (error) {
      shutdownStarted = false
      throw error
    }
  })
  app.on('will-quit', () => settings.close())
  const workspaceTools = new WorkspaceToolsService((projectId, workItemId) =>
    projects.supportingDirectory(projectId, workItemId)
  )
  ipcMain.handle('workspace-tools:request', (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted workspace request.')
    return workspaceTools.request(input)
  })
  providers = await registerProviders(
    app.getPath('userData'),
    trusted,
    projects,
    persistence,
    settings
  )
  await diagnostics.watch()
  settings.beforeChange = (previous, next) => providers!.prepareSettings(previous, next)
  closeIntegrations = registerIntegrations(
    app.getPath('userData'),
    trusted,
    projects,
    persistence,
    settings,
    providers
  )
  settings.afterChange = async (previous, next) => {
    for (const id of providerIds)
      if (JSON.stringify(previous.providers[id]) !== JSON.stringify(next.providers[id]))
        await providers!.discover(id)
  }
  settings.watch()
  terminals = new TerminalService(
    async ({ projectId, workItemId }) =>
      (await projects.supportingDirectory(projectId, workItemId)).path,
    (terminalEvent) => {
      for (const window of BrowserWindow.getAllWindows())
        if (!window.webContents.isDestroyed())
          window.webContents.send('terminal:event', terminalEvent)
    }
  )
  ipcMain.handle('projects:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Project request.')
    const reply = await projects.request(input)
    const request = projectRequestSchema.safeParse(input)
    if (reply.ok && request.success && request.data.action !== 'state')
      for (const other of BrowserWindow.getAllWindows())
        if (other.id !== window.id && trusted(other, other.webContents.getURL()))
          other.webContents.send('workspace:projects-changed', reply)
    return reply
  })
  ipcMain.handle('projects:selectRepository', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Project request.')

    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      title: 'Choose repository folder'
    })
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle('terminal:request', (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Terminal request.')
    return terminals!.request(input)
  })

  updater = new AppUpdater((state) => {
    for (const window of BrowserWindow.getAllWindows())
      if (!window.webContents.isDestroyed()) window.webContents.send('app-updates:state', state)
  })
  ipcMain.handle('app-updates:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted update request.')
    const request = appUpdateRequestSchema.parse(input)
    if (request === 'check') await updater!.check()
    if (request === 'install' && updater!.downloaded) {
      installUpdateOnQuit = true
      app.quit()
    }
    return updater!.snapshot
  })
  updater.start()

  createWindow()
  workspaceWindows = new WorkspaceWindows(app.getPath('userData'), createWindow, trusted)
  await workspaceWindows.initialize().catch((error: unknown) => {
    dialog.showErrorBox(
      'Workspace windows could not be restored',
      error instanceof Error ? error.message : 'Could not restore floating windows.'
    )
  })

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', (event) => {
  if (quitting || !providers) return
  event.preventDefault()
  if (!confirmGovernedClose(BrowserWindow.getFocusedWindow() ?? undefined)) {
    installUpdateOnQuit = false
    return
  }
  if (shutdownStarted) return
  shutdownStarted = true
  terminals?.closeAll()
  void Promise.all([
    closeIntegrations?.(),
    providers.shutdown(),
    workspaceWindows?.preserveForQuit().catch(() => undefined)
  ]).then(async () => {
    await diagnostics?.closeClean()
    quitting = true
    if (installUpdateOnQuit && updater) updater.install()
    else app.quit()
  })
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
