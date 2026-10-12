import { BrowserWindow, ipcMain, screen } from 'electron'
import { z } from 'zod'
import { AtomicJsonFile } from './persistence/AtomicJsonFile'
import { PERSISTENCE_SCHEMA_VERSION, persistenceSchemaVersionSchema } from './persistence/schemas'
import {
  workspaceWindowRequestSchema,
  type WorkspaceWindowRequest
} from '../shared/workspaceWindows'

const documentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  windows: z.array(workspaceWindowRequestSchema).max(32)
})

export class WorkspaceWindows {
  private readonly file: AtomicJsonFile<z.infer<typeof documentSchema>>
  private windows = new Map<string, WorkspaceWindowRequest>()
  private preserving = false
  private approved = new Set<number>()
  private writes: Promise<void> = Promise.resolve()

  constructor(
    directory: string,
    private readonly create: (request: WorkspaceWindowRequest) => BrowserWindow,
    private readonly trusted: (window: BrowserWindow, url: string) => boolean
  ) {
    this.file = new AtomicJsonFile(
      directory,
      'workspace-windows.json',
      documentSchema,
      PERSISTENCE_SCHEMA_VERSION
    )
  }

  async initialize(): Promise<void> {
    ipcMain.handle('workspace:close-window', (event) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      if (
        !window ||
        event.senderFrame !== event.sender.mainFrame ||
        !this.trusted(window, event.senderFrame.url) ||
        ![...this.windows.keys()].some((id) =>
          window.webContents.getURL().endsWith(`#workspace=${id}`)
        )
      )
        throw new Error('Untrusted workspace close request.')
      this.approved.add(window.id)
      window.close()
    })
    ipcMain.handle('workspace:open-window', async (event, input: unknown) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      if (
        !window ||
        event.senderFrame !== event.sender.mainFrame ||
        !this.trusted(window, event.senderFrame.url)
      )
        throw new Error('Untrusted workspace request.')
      const request = workspaceWindowRequestSchema.parse(input)
      if (this.windows.has(request.id)) return
      if (this.windows.size >= 32)
        throw new Error('Close a floating window before opening another.')
      this.open(request)
      await this.save()
    })
    const result = await this.file.read({ schemaVersion: PERSISTENCE_SCHEMA_VERSION, windows: [] })
    if (!result.ok) throw new Error(result.error.message)
    for (const request of result.value.windows) this.open(request)
  }

  private open(request: WorkspaceWindowRequest): void {
    const bounds = request.bounds
    const visible =
      bounds &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea }) =>
            bounds.x + bounds.width > workArea.x &&
            bounds.x < workArea.x + workArea.width &&
            bounds.y + bounds.height > workArea.y &&
            bounds.y < workArea.y + workArea.height
        )
    const window = this.create({ ...request, bounds: visible ? bounds : undefined })
    this.windows.set(request.id, { ...request, bounds: window.getNormalBounds() })
    window.on('close', (event) => {
      if (this.preserving || this.approved.delete(window.id)) return
      event.preventDefault()
      window.webContents.send('workspace:close-requested')
    })
    const remember = (): void => {
      if (window.isDestroyed()) return
      this.windows.set(request.id, { id: request.id, bounds: window.getNormalBounds() })
      void this.save().catch(() => undefined)
    }
    window.on('resized', remember)
    window.on('moved', remember)
    window.on('closed', () => {
      if (this.preserving) return
      this.windows.delete(request.id)
      void this.save().catch(() => undefined)
    })
  }

  preserveForQuit(): Promise<void> {
    this.preserving = true
    return this.save()
  }

  private save(): Promise<void> {
    const document = {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [...this.windows.values()]
    }
    const write = this.writes
      .catch(() => undefined)
      .then(async () => {
        const result = await this.file.write(document)
        if (!result.ok) throw new Error(result.error.message)
      })
    this.writes = write
    return write
  }
}
