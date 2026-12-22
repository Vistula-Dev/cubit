import { UserFacingError } from './UserFacingError.ts'
import type { BrowserWindow } from 'electron'

/** What the application must stop, save, or ask before it closes. */
export interface LifecycleServices {
  runActive: () => boolean
  confirmStoppingRun: (window?: BrowserWindow) => boolean
  closeTerminals: () => void
  closeIntegrations: () => Promise<void>
  shutdownProviders: () => Promise<void>
  preserveWindows: () => Promise<void>
  closeSettings: () => void
  closeDiagnostics: () => Promise<void>
  resetSavedData: () => Promise<void>
  relaunch: () => void
  quit: () => void
  installUpdate: () => void
}

/** Orders shutdown, saved-data reset and update installation so that none can interleave. */
export class AppLifecycle {
  private readonly services: LifecycleServices
  private phase: 'running' | 'closing' | 'closed' = 'running'
  private stoppingRunConfirmed = false
  private installOnQuit = false

  constructor(services: LifecycleServices) {
    this.services = services
  }

  get closing(): boolean {
    return this.phase !== 'running'
  }

  /** The main window closing ends the application, so an active Run needs confirmation first. */
  beforeMainWindowClose(event: { preventDefault: () => void }, window: BrowserWindow): void {
    if (this.phase === 'closed' || !this.services.runActive()) return
    event.preventDefault()
    if (this.confirmClose(window)) this.services.quit()
  }

  beforeQuit(event: { preventDefault: () => void }, window?: BrowserWindow): void {
    if (this.phase === 'closed') return
    event.preventDefault()
    if (!this.confirmClose(window)) {
      this.installOnQuit = false
      return
    }
    if (this.phase === 'running') void this.shutdown()
  }

  installUpdate(): void {
    this.installOnQuit = true
    this.services.quit()
  }

  async reset(): Promise<void> {
    if (this.closing) throw new UserFacingError('The application is already shutting down.')
    if (this.services.runActive())
      throw new UserFacingError('Stop the active Implementation Run before resetting saved data.')
    this.phase = 'closing'
    try {
      this.services.closeTerminals()
      await this.services.closeIntegrations()
      await this.services.shutdownProviders()
      this.services.closeSettings()
      await this.services.closeDiagnostics()
      await this.services.resetSavedData()
      this.services.relaunch()
    } catch (error) {
      this.phase = 'running'
      throw error
    }
  }

  private confirmClose(window?: BrowserWindow): boolean {
    if (this.stoppingRunConfirmed || !this.services.runActive()) return true
    this.stoppingRunConfirmed = this.services.confirmStoppingRun(window)
    return this.stoppingRunConfirmed
  }

  private async shutdown(): Promise<void> {
    this.phase = 'closing'
    this.services.closeTerminals()
    // One service failing to stop must not leave the application unable to quit.
    await Promise.allSettled([
      this.services.closeIntegrations(),
      this.services.shutdownProviders(),
      this.services.preserveWindows()
    ])
    await this.services.closeDiagnostics().catch(() => undefined)
    this.phase = 'closed'
    if (this.installOnQuit) this.services.installUpdate()
    else this.services.quit()
  }
}
