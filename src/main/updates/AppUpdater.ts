import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { reportUnexpectedError } from '../UserFacingError.ts'
import type { AppUpdateState } from '../../shared/appUpdates.ts'

const checkIntervalMs = 4 * 60 * 60 * 1000

/**
 * Keeps Cubit current from its GitHub Releases feed (see electron-builder.yml `publish`).
 * Updates download in the background; installing waits for Cubit's own graceful shutdown.
 */
export class AppUpdater {
  private state: AppUpdateState = {
    status: 'disabled',
    currentVersion: app.getVersion(),
    version: null,
    percent: null,
    message: null,
    checkedAt: null
  }
  private readonly publish: (state: AppUpdateState) => void

  constructor(publish: (state: AppUpdateState) => void) {
    this.publish = publish
  }

  get snapshot(): AppUpdateState {
    return this.state
  }

  get downloaded(): boolean {
    return this.state.status === 'downloaded'
  }

  start(): void {
    // Unpackaged builds have no app-update.yml or installer to replace.
    if (!app.isPackaged) return
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('checking-for-update', () =>
      this.set({ status: 'checking', message: null, checkedAt: new Date().toISOString() })
    )
    autoUpdater.on('update-not-available', () => this.set({ status: 'idle', version: null }))
    autoUpdater.on('update-available', ({ version }) =>
      this.set({ status: 'downloading', version, percent: 0 })
    )
    autoUpdater.on('download-progress', ({ percent }) =>
      this.set({ status: 'downloading', percent: Math.min(100, Math.max(0, percent)) })
    )
    autoUpdater.on('update-downloaded', ({ version }) =>
      this.set({ status: 'downloaded', version, percent: 100 })
    )
    autoUpdater.on('error', (error) => {
      // Being offline is not a defect worth a diagnostic report.
      if (!error.message.startsWith('net::')) reportUnexpectedError(error)
      this.set({
        status: 'error',
        percent: null,
        message: 'Could not update Cubit. Check your internet connection and try again.'
      })
    })
    this.set({ status: 'idle' })
    void this.check()
    setInterval(() => void this.check(), checkIntervalMs).unref()
  }

  async check(): Promise<void> {
    if (this.state.status !== 'idle' && this.state.status !== 'error') return
    // Failures arrive through the 'error' event.
    await autoUpdater.checkForUpdates().catch(() => undefined)
  }

  /** Call once Cubit has stopped its own work; quits, installs silently, and relaunches. */
  install(): void {
    autoUpdater.quitAndInstall(true, true)
  }

  private set(change: Partial<AppUpdateState>): void {
    this.state = { ...this.state, ...change }
    this.publish(this.state)
  }
}
