import {
  app,
  BrowserWindow,
  nativeTheme,
  shell,
  type Event,
  type RenderProcessGoneDetails
} from 'electron'
import { windowColors } from '../../shared/windowColors.ts'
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
    const colors = nativeWindowColors()
    const window = new BrowserWindow({
      backgroundColor: colors.background,
      width: 900,
      height: 670,
      minWidth: 400,
      minHeight: 300,
      ...workspace?.bounds,
      title: formatWorkbenchWindowName(!workspace, []),
      show: false,
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      ...(process.platform !== 'darwin' ? { titleBarOverlay: colors.overlay } : {}),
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
    const updateColors = (): void => {
      const { background, overlay } = nativeWindowColors()
      window.setBackgroundColor(background)
      if (process.platform !== 'darwin') window.setTitleBarOverlay(overlay)
    }
    nativeTheme.on('updated', updateColors)
    window.once('closed', () => nativeTheme.off('updated', updateColors))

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

function nativeWindowColors(): { background: string; overlay: Electron.TitleBarOverlayOptions } {
  const colors = windowColors[nativeTheme.shouldUseDarkColors ? 'dark' : 'light']
  return {
    background: colors.background,
    overlay: {
      color: colors['background-secondary'],
      symbolColor: colors['foreground-secondary'],
      height: 36
    }
  }
}
