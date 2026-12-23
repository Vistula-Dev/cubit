import { BrowserWindow, ipcMain } from 'electron'

export type TrustedWindow = (window: BrowserWindow, url: string) => boolean

/** The only IPC boundary: every request and broadcast is limited to Cubit's own windows. */
export class TrustedIpc {
  private readonly trusted: TrustedWindow

  constructor(trusted: TrustedWindow) {
    this.trusted = trusted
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
      return handler(input, window)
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
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed() && (!interested || interested(window)))
        this.send(window, channel, payload)
  }
}
