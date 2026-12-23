import { screen, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import {
  PERSISTENCE_SCHEMA_VERSION,
  persistenceSchemaVersionSchema
} from '../persistence/schemas.ts'
import {
  workbenchWindowRequestSchema,
  type WorkbenchWindowReply,
  type WorkbenchWindowRequest
} from '../../shared/workbenchWindows.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { persistenceFailure } from '../persistence/SavedState.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'

const documentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  windows: z.array(workbenchWindowRequestSchema).max(32)
})

/** Runs a window request and reports why it failed, if it did. */
async function reply(
  failure: string,
  operation: () => void | Promise<void>
): Promise<WorkbenchWindowReply> {
  try {
    await operation()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: userMessage(error, failure) }
  }
}

export class WorkbenchWindows {
  private readonly ipc: TrustedIpc
  private readonly create: (request: WorkbenchWindowRequest) => BrowserWindow
  private readonly file: AtomicJsonFile<z.infer<typeof documentSchema>>
  private windows = new Map<string, WorkbenchWindowRequest>()
  private preserving = false
  private restored = false
  private approved = new Set<number>()
  private writes: Promise<void> = Promise.resolve()

  constructor(
    directory: string,
    ipc: TrustedIpc,
    create: (request: WorkbenchWindowRequest) => BrowserWindow
  ) {
    this.ipc = ipc
    this.create = create
    this.file = new AtomicJsonFile(
      directory,
      'workspace-windows.json',
      documentSchema,
      PERSISTENCE_SCHEMA_VERSION
    )
  }

  async initialize(): Promise<void> {
    this.ipc.handle('workspace:close-window', (_input, window) =>
      reply('Could not close the floating window.', () => this.close(window))
    )
    this.ipc.handle('workspace:open-window', (input) =>
      reply('Could not open a floating window.', () => this.openRequested(input))
    )
    const result = await this.file.read({ schemaVersion: PERSISTENCE_SCHEMA_VERSION, windows: [] })
    if (!result.ok) throw persistenceFailure(result.error)
    for (const request of result.value.windows) this.open(request)
    this.restored = true
  }

  private close(window: BrowserWindow): void {
    const url = window.webContents.getURL()
    if (![...this.windows.keys()].some((id) => url.endsWith(`#workspace=${id}`)))
      throw new UserFacingError('Only a floating workspace window can close itself.')
    this.approved.add(window.id)
    window.close()
  }

  private async openRequested(input: unknown): Promise<void> {
    const request = workbenchWindowRequestSchema.parse(input)
    if (this.windows.has(request.id)) return
    if (this.windows.size >= 32)
      throw new UserFacingError('Close a floating window before opening another.')
    this.open(request)
    await this.save()
  }

  private open(request: WorkbenchWindowRequest): void {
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
      void this.save().catch(reportUnexpectedError)
    }
    window.on('resized', remember)
    window.on('moved', remember)
    window.on('closed', () => {
      if (this.preserving) return
      this.windows.delete(request.id)
      void this.save().catch(reportUnexpectedError)
    })
  }

  /** Keeps the saved list if quitting comes before it was restored. */
  async preserveForQuit(): Promise<void> {
    this.preserving = true
    if (this.restored) await this.save()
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
        if (!result.ok) throw persistenceFailure(result.error)
      })
    this.writes = write
    return write
  }
}
