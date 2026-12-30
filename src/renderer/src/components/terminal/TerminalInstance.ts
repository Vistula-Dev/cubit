import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal, type IMarker, type ITerminalOptions } from '@xterm/xterm'
import type { TerminalScope, TerminalShell } from '../../../../shared/terminal'
import { isMac } from '../../utils/platform'
import { terminalPaste, type PasteRequest } from './terminalPaste'

const linkHint = `${isMac ? 'Cmd' : 'Ctrl'}+click to open`

/** The main process sends http and https addresses to the system browser and drops all others. */
function openLink(event: MouseEvent, url: string): void {
  if (isMac ? event.metaKey : event.ctrlKey) window.open(url)
}

export class TerminalInstance {
  readonly id = crypto.randomUUID()
  readonly terminal: Terminal
  readonly scope: TerminalScope
  readonly shell: TerminalShell
  directory = ''
  get sessionId(): string | undefined {
    return this.openedId
  }
  private openedId?: string
  private ready = false
  private firstMeasurement?: () => void
  private measured = false
  private unsubscribe: () => void
  private disposed = false
  private markers: IMarker[] = []
  private integrationAvailable = false
  private atPrompt = false
  private shellClearAvailable = false
  private readonly integrationListeners = new Set<() => void>()
  readonly getIntegrationSnapshot = (): boolean => this.integrationAvailable
  readonly subscribeIntegration = (listener: () => void): (() => void) => {
    this.integrationListeners.add(listener)
    return () => this.integrationListeners.delete(listener)
  }
  private askPaste?: (request: PasteRequest) => void
  private host?: HTMLElement
  private onLinkHint?: (hint: string | null) => void
  private observer?: ResizeObserver
  private fitFrame?: number
  private outputFrame?: number
  private output = ''
  private visible = false
  private resizeTimer?: ReturnType<typeof setTimeout>

  constructor(scope: TerminalScope, shell: TerminalShell, options: ITerminalOptions) {
    this.scope = scope
    this.shell = shell
    const leave = (): void => this.onLinkHint?.(null)
    this.terminal = new Terminal({
      ...options,
      allowProposedApi: true,
      // Links a program labels itself (OSC 8) can hide their address, so the hint shows it.
      linkHandler: {
        activate: openLink,
        hover: (_event, url) => this.onLinkHint?.(`${linkHint} ${url}`),
        leave
      }
    })
    this.terminal.loadAddon(
      new WebLinksAddon(openLink, { hover: () => this.onLinkHint?.(linkHint), leave })
    )
    this.unsubscribe = window.api.terminal.onEvent((event) => {
      if (event.sessionId !== this.sessionId) return
      this.output += event.data
      if (event.finished) {
        this.flushOutput()
        this.onExit?.()
      } else this.scheduleOutput()
    })
    this.terminal.onData((data) => {
      if (!this.sessionId || !this.ready) return
      for (let offset = 0; offset < data.length; offset += 100_000)
        void this.send(data.slice(offset, offset + 100_000))
    })
    this.terminal.onResize(({ cols, rows }) => {
      if (!this.sessionId || !this.ready) return
      clearTimeout(this.resizeTimer)
      this.resizeTimer = setTimeout(() => {
        if (this.sessionId && !this.disposed)
          void window.api.terminal.request({
            action: 'resize',
            sessionId: this.sessionId,
            columns: cols,
            rows
          })
      }, 100)
    })
    // shortcut: command jumps require OSC 133 shell integration; shells without it retain normal scrollback navigation.
    this.terminal.parser.registerOscHandler(133, (data) => {
      if (data.split(';')[0] === 'C') this.atPrompt = false
      if (data.split(';')[0] === 'A') {
        this.atPrompt = true
        if (!this.integrationAvailable) {
          this.integrationAvailable = true
          for (const listener of this.integrationListeners) listener()
        }
        this.markers = this.markers.filter((marker) => !marker.isDisposed)
        const marker = this.terminal.registerMarker(0)
        if (marker) this.markers.push(marker)
      }
      return false
    })
    this.terminal.parser.registerOscHandler(633, (data) => {
      if (data === 'P;cubitClear=1') this.shellClearAvailable = true
      return false
    })
  }

  onExit?: () => void

  /** Opens the shell and resolves with why that failed, or with null. */
  async start(): Promise<string | null> {
    if (!this.measured && !this.disposed)
      await new Promise<void>((resolve) => {
        this.firstMeasurement = resolve
      })
    if (this.disposed) return null
    const columns = this.terminal.cols
    const rows = this.terminal.rows
    const reply = await window.api.terminal.request({
      action: 'open',
      scope: this.scope,
      shellId: this.shell.id,
      columns,
      rows
    })
    if (!reply.ok) return reply.error
    if (this.disposed) {
      await window.api.terminal.request({ action: 'close', sessionId: reply.sessionId })
      return null
    }
    this.directory = reply.workingDirectory
    this.openedId = reply.sessionId
    let syncedColumns = columns
    let syncedRows = rows
    const syncDimensions = async (): Promise<string | null> => {
      while (syncedColumns !== this.terminal.cols || syncedRows !== this.terminal.rows) {
        syncedColumns = this.terminal.cols
        syncedRows = this.terminal.rows
        const resized = await window.api.terminal.request({
          action: 'resize',
          sessionId: this.sessionId!,
          columns: syncedColumns,
          rows: syncedRows
        })
        if (!resized.ok) return resized.error
        if (this.disposed) return null
      }
      return null
    }
    const resizeError = await syncDimensions()
    if (resizeError || this.disposed) return resizeError
    const attached = await window.api.terminal.request({
      action: 'attach',
      sessionId: reply.sessionId
    })
    if (!attached.ok) return attached.error
    if (this.disposed) return null
    const lateResizeError = await syncDimensions()
    if (lateResizeError || this.disposed) return lateResizeError
    this.ready = true
    this.fit()
    return null
  }

  mount(
    host: HTMLElement,
    onLinkHint: (hint: string | null) => void,
    askPaste?: (request: PasteRequest) => void
  ): void {
    this.askPaste = askPaste
    // Capture native shortcuts and middle-click before xterm consumes the paste.
    host.addEventListener('paste', this.onPaste, true)
    this.host = host
    this.onLinkHint = onLinkHint
    if (this.terminal.element) host.append(this.terminal.element)
    else this.terminal.open(host)
    this.observer?.disconnect()
    this.observer = new ResizeObserver(() => this.fit())
    this.observer.observe(host)
    this.fit()
  }

  unmount(): void {
    this.visible = false
    this.observer?.disconnect()
    this.host?.removeEventListener('paste', this.onPaste, true)
    this.askPaste = undefined
    this.host = undefined
    this.onLinkHint = undefined
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    if (visible) {
      this.scheduleOutput()
      this.fit()
    }
  }

  private scheduleOutput(): void {
    if (!this.visible || !this.output || this.outputFrame !== undefined || this.disposed) return
    this.outputFrame = requestAnimationFrame(() => {
      this.outputFrame = undefined
      if (this.visible && !this.disposed) this.flushOutput()
    })
  }

  private flushOutput(): void {
    if (this.outputFrame !== undefined) cancelAnimationFrame(this.outputFrame)
    this.outputFrame = undefined
    if (this.output && !this.disposed) this.terminal.write(this.output)
    this.output = ''
  }

  fit(): void {
    if (this.fitFrame !== undefined || this.disposed) return
    this.fitFrame = requestAnimationFrame(() => {
      this.fitFrame = undefined
      this.measure()
    })
  }

  private measure(): void {
    if (!this.host || this.host.clientWidth === 0 || this.host.clientHeight === 0) return
    const screen = this.terminal.element?.querySelector('.xterm-screen')
    const bounds = screen?.getBoundingClientRect()
    if (!bounds?.width || !bounds.height) return
    const cellWidth = bounds.width / this.terminal.cols
    const cellHeight = bounds.height / this.terminal.rows
    const style = getComputedStyle(this.host)
    const width =
      this.host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const height =
      this.host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    const cols = Math.min(1_000, Math.max(2, Math.floor((width - 16) / cellWidth)))
    const rows = Math.min(1_000, Math.max(1, Math.floor(height / cellHeight)))
    if (cols !== this.terminal.cols || rows !== this.terminal.rows) this.terminal.resize(cols, rows)
    if (!this.measured) {
      this.measured = true
      this.firstMeasurement?.()
      this.firstMeasurement = undefined
    }
  }

  jump(direction: number): void {
    const line = this.terminal.buffer.active.viewportY
    const lines = this.markers.filter((marker) => !marker.isDisposed).map((marker) => marker.line)
    const target =
      direction < 0 ? lines.findLast((value) => value < line) : lines.find((value) => value > line)
    if (target !== undefined) this.terminal.scrollToLine(target)
  }

  async clear(): Promise<void> {
    if (!this.sessionId || this.disposed) return
    try {
      const reply = await window.api.terminal.request({
        action: 'clear',
        sessionId: this.sessionId
      })
      if (this.disposed) return
      if (reply.ok) {
        this.terminal.clear()
        // PSReadLine caches prompt coordinates separately from the terminal display.
        if (this.atPrompt && this.shellClearAvailable) await this.send('\u001b[24;8~')
      } else this.terminal.write(`\r\n${reply.error}\r\n`)
    } catch {
      if (!this.disposed) this.terminal.write('\r\nCould not clear terminal.\r\n')
    }
  }

  async copy(): Promise<void> {
    try {
      if (this.terminal.hasSelection())
        await navigator.clipboard.writeText(this.terminal.getSelection())
    } catch {
      this.terminal.write('\r\nCould not copy terminal selection.\r\n')
    }
  }

  private readonly onPaste = (event: ClipboardEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    if (event.clipboardData) this.pasteText(event.clipboardData.getData('text/plain'))
  }

  private pasteText(text: string): void {
    if (this.disposed || !this.host) return
    terminalPaste(text, this.terminal.modes.bracketedPasteMode, this.askPaste, (value) => {
      if (!this.disposed) this.terminal.paste(value)
    })
  }

  async paste(): Promise<void> {
    try {
      this.pasteText(await navigator.clipboard.readText())
    } catch {
      this.terminal.write('\r\nCould not read the clipboard. Use the system paste shortcut.\r\n')
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.fitFrame !== undefined) cancelAnimationFrame(this.fitFrame)
    if (this.outputFrame !== undefined) cancelAnimationFrame(this.outputFrame)
    clearTimeout(this.resizeTimer)
    this.output = ''
    this.firstMeasurement?.()
    this.firstMeasurement = undefined
    this.unmount()
    this.unsubscribe()
    this.integrationListeners.clear()
    if (this.sessionId)
      void window.api.terminal.request({ action: 'close', sessionId: this.sessionId })
    this.terminal.dispose()
  }

  private async send(data: string): Promise<void> {
    try {
      const reply = await window.api.terminal.request({
        action: 'input',
        sessionId: this.sessionId!,
        data
      })
      if (!reply.ok && !this.disposed) this.terminal.write(`\r\n${reply.error}\r\n`)
    } catch {
      if (!this.disposed) this.terminal.write('\r\nTerminal connection failed.\r\n')
    }
  }
}
