import { BrowserWindow, ipcMain } from 'electron'
import type { PerformanceTracker } from './performance/PerformanceTracker.ts'

export type TrustedWindow = (window: BrowserWindow, url: string) => boolean

function ipcMetricName(channel: string, input: unknown): string {
  if (
    input &&
    typeof input === 'object' &&
    'action' in input &&
    typeof (input as { action?: unknown }).action === 'string'
  ) {
    return `${channel}.${(input as { action: string }).action}`
  }
  return channel
}

/** The only IPC boundary: every request and broadcast is limited to Cubit's own windows. */
export class TrustedIpc {
  private readonly trusted: TrustedWindow
  private readonly performance?: PerformanceTracker

  constructor(trusted: TrustedWindow, performance?: PerformanceTracker) {
    this.trusted = trusted
    this.performance = performance
  }

  /** Registers a handler that only the top frame of a trusted window can reach. */
  handle(channel: string, handler: (input: unknown, window: BrowserWindow) => unknown): void {
    ipcMain.handle(channel, (event, input: unknown) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      if (
        !window ||
        event.senderFrame !== event.sender.mainFrame ||
        !this.trusted(window, event.senderFrame.url)
      )
        throw new Error(`Untrusted ${channel} request.`)
      if (!this.performance || channel === 'performance:request') return handler(input, window)
      const metric = ipcMetricName(channel, input)
      this.performance.increment(`ipc.request.${metric}`)
      return this.performance.measure('ipc', metric, () => handler(input, window))
    })
  }

  send(window: BrowserWindow, channel: string, payload?: unknown): void {
    if (!window.isDestroyed() && this.trusted(window, window.webContents.getURL()))
      window.webContents.send(channel, payload)
  }

  broadcast(
    channel: string,
    payload?: unknown,
    interested?: (window: BrowserWindow) => boolean
  ): void {
    this.performance?.increment(`ipc.broadcast.${channel}`)
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed() && (!interested || interested(window)))
        this.send(window, channel, payload)
  }
}
