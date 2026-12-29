import { app, BrowserWindow, shell, type Event, type RenderProcessGoneDetails } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { is } from '@electron-toolkit/utils'
import icon from '../../../resources/favicon.png?asset'
import {
  formatWorkbenchWindowName,
  type WorkbenchWindowRequest
} from '../../shared/workbenchWindows.ts'
import { registerWorkspaceBrowser } from './registerWorkspaceBrowser.ts'
import { registerSpellchecking } from './registerSpellchecking.ts'

const rendererFile = join(__dirname, '../renderer/index.html')

interface TitleBarColors {
  color: string
  symbolColor: string
}

interface AppWindowHooks {
  /** Runs before the main window closes; floating windows have their own close protocol. */
  onMainClose: (event: Event, window: BrowserWindow) => void
  onRendererGone: (details: RenderProcessGoneDetails, floating: boolean, windowId: number) => void
  onMainWindowReadyToShow?: () => void
}

/** Creates Cubit's windows and knows which page each one is allowed to show. */
export class AppWindows {
  private readonly urls = new Map<number, string>()
  private readonly hooks: AppWindowHooks
  private readonly developmentUrl?: string
  private readonly rendererUrl: string

  constructor(hooks: AppWindowHooks) {
    this.hooks = hooks
    this.developmentUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
    this.rendererUrl = new URL(this.developmentUrl || pathToFileURL(rendererFile).href).href
  }

  trusted = (window: BrowserWindow, url: string): boolean => url === this.urls.get(window.id)

  /** A hidden window stays so until its creator shows it. */
  create = (workspace?: WorkbenchWindowRequest, hidden = false): BrowserWindow => {
    const window = new BrowserWindow({
      width: 900,
      height: 670,
      minWidth: 400,
      minHeight: 300,
      ...workspace?.bounds,
      title: formatWorkbenchWindowName(!workspace, []),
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
    const url = workspace ? `${this.rendererUrl}#workspace=${workspace.id}` : this.rendererUrl
    this.urls.set(window.id, url)
    window.on('page-title-updated', (event) => event.preventDefault())
    window.on('closed', () => this.urls.delete(window.id))
    window.on('ready-to-show', () => {
      if (!workspace) this.hooks.onMainWindowReadyToShow?.()
      if (!hidden) window.show()
    })
    if (!workspace) window.on('close', (event) => this.hooks.onMainClose(event, window))
    window.webContents.on('render-process-gone', (_event, details) =>
      this.hooks.onRendererGone(details, Boolean(workspace), window.id)
    )

    registerSpellchecking(window.webContents)
    registerWorkspaceBrowser(window)
    this.restrictNavigation(window, url)
    if (process.platform !== 'darwin') matchTitleBar(window)

    if (this.developmentUrl) void window.loadURL(url)
    else void window.loadFile(rendererFile, workspace ? { hash: `workspace=${workspace.id}` } : {})
    return window
  }

  /** On macOS, clicking the dock icon reopens the main window. */
  reopenOnActivate(onMainWindowCreated?: (window: BrowserWindow) => void): void {
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        const window = this.create()
        onMainWindowCreated?.(window)
      }
    })
  }

  private restrictNavigation({ webContents }: BrowserWindow, allowedUrl: string): void {
    webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    webContents.on('will-navigate', (event, url) => {
      if (url !== allowedUrl) event.preventDefault()
    })
  }
}

/** Colors the native window controls from the renderer's theme. */
function matchTitleBar(window: BrowserWindow): void {
  window.webContents.on('did-finish-load', () => {
    void window.webContents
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
        if (!window.isDestroyed() && colors.color && colors.symbolColor)
          window.setTitleBarOverlay({ ...colors, height: 36 })
      })
      .catch(() => undefined)
  })
}
