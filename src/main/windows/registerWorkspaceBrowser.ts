import { session, type BrowserWindow, type Session } from 'electron'
import { registerSpellchecking } from './registerSpellchecking.ts'

const configuredSessions = new WeakSet<Session>()

function configureBrowserSession(browserSession: Session): void {
  if (configuredSessions.has(browserSession)) return
  configuredSessions.add(browserSession)
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  browserSession.setPermissionCheckHandler(() => false)
  browserSession.on('will-download', (event) => event.preventDefault())
  browserSession.webRequest.onBeforeRequest((details, callback) => {
    const allowed = /^(https?:|wss?:|data:|blob:)/.test(details.url)
    callback({ cancel: !allowed })
  })
}

export function registerWorkspaceBrowser(window: BrowserWindow): void {
  configureBrowserSession(session.fromPartition('supporting-browser'))
  window.webContents.on('will-attach-webview', (event, preferences, parameters) => {
    if (parameters.partition !== 'supporting-browser' || !/^https?:\/\//.test(parameters.src)) {
      event.preventDefault()
      return
    }
    delete preferences.preload
    preferences.nodeIntegration = false
    preferences.nodeIntegrationInSubFrames = false
    preferences.contextIsolation = true
    preferences.sandbox = true
    preferences.webSecurity = true
    preferences.webviewTag = false
  })
  window.webContents.on('did-attach-webview', (_event, contents) => {
    registerSpellchecking(contents, window.webContents)
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event, url) => {
      if (!/^https?:\/\//.test(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url) => {
      if (!/^https?:\/\//.test(url)) event.preventDefault()
    })
  })
}
