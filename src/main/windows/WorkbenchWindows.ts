import { screen, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import {
  PERSISTENCE_SCHEMA_VERSION,
  persistenceSchemaVersionSchema
} from '../persistence/schemas.ts'
import {
  shownViewsSchema,
  viewTransferRequestSchema,
  workbenchWindowRequestSchema,
  type ViewTransferReply,
  type ViewTransferRequest,
  type WorkbenchWindowReply,
  type WorkbenchWindowRequest
} from '../../shared/workbenchWindows.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { persistenceFailure } from '../persistence/SavedState.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { ViewTransfers } from './ViewTransfers.ts'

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

type CreateWindow = (request: WorkbenchWindowRequest, hidden?: boolean) => BrowserWindow

export class WorkbenchWindows {
  private readonly ipc: TrustedIpc
  private readonly create: CreateWindow
  private readonly transfers: ViewTransfers
  private readonly file: AtomicJsonFile<z.infer<typeof documentSchema>>
  private windows = new Map<string, WorkbenchWindowRequest>()
  /** Windows whose views are still in transfer, which a restart must not restore. */
  private readonly arriving = new Set<string>()
  private preserving = false
  private restored = false
  private approved = new Set<number>()
  private writes: Promise<void> = Promise.resolve()

  constructor(directory: string, ipc: TrustedIpc, create: CreateWindow) {
    this.ipc = ipc
    this.transfers = new ViewTransfers((window, update) =>
      ipc.send(window, 'workspace:views-updated', update)
    )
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
    this.ipc.handle('workspace:transfer', async (input, window): Promise<ViewTransferReply> => {
      try {
        const request = viewTransferRequestSchema.parse(input)
        return { ok: true, transferId: await this.transfer(request, window) }
      } catch (error) {
        return { ok: false, error: userMessage(error, 'Could not open a floating window.') }
      }
    })
    this.ipc.handle('workspace:views-shown', (input, window) =>
      reply('Could not confirm the views.', () =>
        this.transfers.shown(window, shownViewsSchema.parse(input))
      )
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

  /** Returns the transfer's ID once the requested step is done. */
  private async transfer(request: ViewTransferRequest, source: BrowserWindow): Promise<string> {
    if (request.action === 'start') return this.startTransfer(request, source)
    const { transferId } = request
    switch (request.action) {
      case 'wait':
        await this.transfers.wait(transferId, source)
        break
      case 'update':
        await this.transfers.update(transferId, source, request.views)
        break
      case 'complete':
        await this.transfers.complete(transferId, source)
        break
      case 'cancel':
        this.transfers.cancel(transferId, source)
    }
    return transferId
  }

  private startTransfer(
    { window: request, views, copy }: Extract<ViewTransferRequest, { action: 'start' }>,
    source: BrowserWindow
  ): string {
    if (this.windows.has(request.id)) throw new UserFacingError('This window is already open.')
    if (this.windows.size >= 32)
      throw new UserFacingError('Close a floating window before opening another.')
    this.arriving.add(request.id)
    // Hidden until the views arrive, so that nobody edits them in both windows.
    const destination = this.open(request, true)
    return this.transfers.start({
      source,
      destination,
      views,
      copy,
      finish: async () => {
        this.arriving.delete(request.id)
        await this.save()
        if (destination.isDestroyed()) throw new UserFacingError('The new window was closed.')
        destination.show()
      },
      abandon: () => destination.destroy()
    })
  }

  private open(request: WorkbenchWindowRequest, hidden = false): BrowserWindow {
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
    const window = this.create({ ...request, bounds: visible ? bounds : undefined }, hidden)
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
      this.arriving.delete(request.id)
      void this.save().catch(reportUnexpectedError)
    })
    return window
  }

  /** Keeps the saved list if quitting comes before it was restored. */
  async preserveForQuit(): Promise<void> {
    this.preserving = true
    if (this.restored) await this.save()
  }

  private save(): Promise<void> {
    const document = {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [...this.windows.values()].filter(({ id }) => !this.arriving.has(id))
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
