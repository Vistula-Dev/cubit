import { app, dialog, shell, BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'node:url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerProviders } from './providers/ipc'
import type { ProviderManager } from './providers/ProviderManager'
import { PersistenceService } from './persistence/PersistenceService'
import { ProjectService } from './projects/ProjectService'
import { TerminalService } from './terminal/TerminalService'
import { WorkspaceToolsService } from './repository/WorkspaceToolsService'
import { registerWorkspaceBrowser } from './repository/registerWorkspaceBrowser'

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

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    ...(process.platform !== 'darwin' ? { titleBarOverlay: true } : {}),
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })

  registerWorkspaceBrowser(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })
  mainWindow.on('close', (event) => {
    if (quitting || !providers?.governedRunActive) return
    event.preventDefault()
    if (confirmGovernedClose(mainWindow)) app.quit()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) event.preventDefault()
  })
  mainWindow.webContents.on('render-process-gone', () => {
    void providers?.stopAll()
    terminals?.closeAll()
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
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark'
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const persistence = new PersistenceService(app.getPath('userData'))
  const projects = new ProjectService(persistence)
  const trusted = (_window: BrowserWindow, url: string): boolean => url === rendererUrl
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
  providers = await registerProviders(app.getPath('userData'), trusted, projects, persistence)
  terminals = new TerminalService(
    (workItemId) => projects.terminalDirectory(workItemId),
    (terminalEvent) => {
      for (const window of BrowserWindow.getAllWindows())
        if (!window.webContents.isDestroyed())
          window.webContents.send('terminal:event', terminalEvent)
    }
  )
  ipcMain.handle('projects:request', (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Project request.')
    return projects.request(input)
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
      title: 'Choose local Git repository'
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

  createWindow()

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
  if (!confirmGovernedClose(BrowserWindow.getFocusedWindow() ?? undefined)) return
  if (shutdownStarted) return
  shutdownStarted = true
  terminals?.closeAll()
  void providers.shutdown().then(() => {
    quitting = true
    app.quit()
  })
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
