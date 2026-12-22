import { session, type BrowserWindow } from 'electron'
import { registerSpellchecking } from '../registerSpellchecking.ts'

export function registerWorkspaceBrowser(window: BrowserWindow): void {
  const browserSession = session.fromPartition('supporting-browser')
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  browserSession.setPermissionCheckHandler(() => false)
  browserSession.on('will-download', (event) => event.preventDefault())
  browserSession.webRequest.onBeforeRequest((details, callback) => {
    const allowed = /^(https?:|wss?:|data:|blob:)/.test(details.url)
    callback({ cancel: !allowed })
  })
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
