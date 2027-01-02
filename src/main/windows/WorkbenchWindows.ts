import { screen, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import {
  PERSISTENCE_SCHEMA_VERSION,
  persistenceSchemaVersionSchema
} from '../persistence/schemas.ts'
import {
  MAIN_WINDOW_ID,
  MAIN_WINDOW_NAME,
  formatWorkbenchWindowName,
  shownViewsSchema,
  viewTransferRequestSchema,
  workbenchWindowIdSchema,
  workbenchWindowRequestSchema,
  workbenchWindowViewsReportSchema,
  type WorkbenchWindowId,
  type WorkbenchWindowListReply,
  type ViewTransferReply,
  type ViewTransferRequest,
  type WorkbenchWindowReply,
  type WorkbenchWindowRequest,
  type WorkbenchWindowSummary,
  type WorkbenchWindowView
} from '../../shared/workbenchWindows.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { persistenceFailure } from '../persistence/SavedState.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { ensureReachableBounds, sameWindowRect, type WindowRect } from './reachableBounds.ts'
import { ViewTransfers } from './ViewTransfers.ts'

const MAX_FLOATING_WINDOWS = 32

const documentSchema = z.object({
  schemaVersion: persistenceSchemaVersionSchema,
  savedAt: z.iso.datetime().optional(),
  windows: z.array(workbenchWindowRequestSchema).max(MAX_FLOATING_WINDOWS)
})

interface OpenWindow {
  id: WorkbenchWindowId
  isMain: boolean
  window: BrowserWindow
  views: WorkbenchWindowView[]
  name: string
}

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

type CreateWindow = (request?: WorkbenchWindowRequest, hidden?: boolean) => BrowserWindow

export class WorkbenchWindows {
  private readonly ipc: TrustedIpc
  private readonly create: CreateWindow
  private mainReady = false
  private readonly pendingReturns = new Map<string, () => void>()
  private readonly transfers: ViewTransfers
  private readonly file: AtomicJsonFile<z.infer<typeof documentSchema>>
  private savedFloating = new Map<string, WorkbenchWindowRequest>()
  private openWindows = new Map<WorkbenchWindowId, OpenWindow>()
  private windowIds = new Map<number, WorkbenchWindowId>()
  /** Windows whose views are still in transfer, which a restart must not restore. */
  private readonly arriving = new Set<string>()
  private preserving = false
  private restored = false
  private approved = new Set<number>()
  private writes: Promise<void> = Promise.resolve()
  private lastPublishedJson = ''
  private displayListenersAttached = false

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

  /** Registers the main application window so it appears in the shared list and stays reachable. */
  registerMainWindow(window: BrowserWindow): void {
    this.mainReady = false
    const existing = this.openWindows.get(MAIN_WINDOW_ID)
    if (existing) this.windowIds.delete(existing.window.id)
    const entry: OpenWindow = {
      id: MAIN_WINDOW_ID,
      isMain: true,
      window,
      views: [],
      name: MAIN_WINDOW_NAME
    }
    this.openWindows.set(MAIN_WINDOW_ID, entry)
    this.windowIds.set(window.id, MAIN_WINDOW_ID)
    if (!window.isDestroyed()) window.setTitle(MAIN_WINDOW_NAME)
    window.on('restore', () => this.ensureWindowReachable(entry))
    window.on('closed', () => {
      if (this.openWindows.get(MAIN_WINDOW_ID)?.window === window) {
        this.openWindows.delete(MAIN_WINDOW_ID)
      }
      this.windowIds.delete(window.id)
      this.publish()
    })
    this.publish()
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
      reply('Could not confirm the views.', () => {
        const shown = shownViewsSchema.parse(input)
        if (this.windowIds.get(window.id) === MAIN_WINDOW_ID && !shown.transferId) {
          this.mainReady = true
          for (const send of this.pendingReturns.values()) send()
          this.pendingReturns.clear()
          return
        }
        this.transfers.shown(window, shown)
      })
    )
    this.ipc.handle('workspace:list-windows', (): WorkbenchWindowListReply => ({
      ok: true,
      windows: this.snapshot()
    }))
    this.ipc.handle('workspace:focus-window', (input, window) =>
      reply('Could not focus the window.', () => this.focusRequested(input, window))
    )
    this.ipc.handle('workspace:report-views', (input, window) =>
      reply('Could not update the window views.', () => this.reportViews(input, window))
    )
    this.attachDisplayListeners()

    const result = await this.file.read({ schemaVersion: PERSISTENCE_SCHEMA_VERSION, windows: [] })
    if (!result.ok) throw persistenceFailure(result.error)
    let boundsAdjusted = false
    for (const request of result.value.windows) {
      if (this.open(request).boundsAdjusted) boundsAdjusted = true
    }
    this.restored = true
    this.publish()
    if (boundsAdjusted) await this.save()
  }

  dispose(): void {
    if (!this.displayListenersAttached || typeof screen.removeListener !== 'function') return
    screen.removeListener('display-added', this.onDisplaysChanged)
    screen.removeListener('display-removed', this.onDisplaysChanged)
    screen.removeListener('display-metrics-changed', this.onDisplaysChanged)
    this.displayListenersAttached = false
  }

  snapshot(): WorkbenchWindowSummary[] {
    const ordered: OpenWindow[] = []
    const main = this.openWindows.get(MAIN_WINDOW_ID)
    if (main && !main.window.isDestroyed()) ordered.push(main)
    for (const entry of this.openWindows.values()) {
      if (entry.isMain || entry.window.isDestroyed() || this.arriving.has(entry.id)) continue
      ordered.push(entry)
    }
    return ordered.map((entry) => ({
      id: entry.id,
      name: entry.name,
      isMain: entry.isMain,
      records: entry.views.map(({ kind, entityId, projectId }) => ({
        kind,
        entityId,
        ...(projectId !== undefined ? { projectId } : {})
      }))
    }))
  }

  private attachDisplayListeners(): void {
    if (this.displayListenersAttached || typeof screen.on !== 'function') return
    screen.on('display-added', this.onDisplaysChanged)
    screen.on('display-removed', this.onDisplaysChanged)
    screen.on('display-metrics-changed', this.onDisplaysChanged)
    this.displayListenersAttached = true
  }

  private readonly onDisplaysChanged = (): void => {
    for (const entry of this.openWindows.values()) this.ensureWindowReachable(entry)
  }

  private workAreas(): WindowRect[] {
    return screen.getAllDisplays().map(({ workArea }) => workArea)
  }

  private currentScreenWorkArea(
    callerWindow: BrowserWindow,
    workAreas: readonly WindowRect[]
  ): WindowRect | undefined {
    if (!callerWindow.isDestroyed() && typeof screen.getDisplayMatching === 'function') {
      return screen.getDisplayMatching(callerWindow.getBounds()).workArea
    }
    if (typeof screen.getPrimaryDisplay === 'function') {
      return screen.getPrimaryDisplay().workArea
    }
    return workAreas[0]
  }

  private ensureWindowReachable(entry: OpenWindow, preferredWorkArea?: WindowRect): void {
    const { window } = entry
    if (
      window.isDestroyed() ||
      window.isMinimized() ||
      window.isMaximized() ||
      window.isFullScreen()
    )
      return
    const workAreas = this.workAreas()
    const current = window.getBounds()
    const next = ensureReachableBounds(current, workAreas, { preferredWorkArea })
    if (!next || sameWindowRect(current, next)) return
    window.setBounds(next)
    if (!entry.isMain && !this.preserving) {
      this.savedFloating.set(entry.id, { id: entry.id, bounds: window.getNormalBounds() })
      void this.save().catch(reportUnexpectedError)
    }
  }

  private close(window: BrowserWindow): void {
    const id = this.windowIds.get(window.id)
    if (!id || id === MAIN_WINDOW_ID)
      throw new UserFacingError('Only a floating workspace window can close itself.')
    this.approved.add(window.id)
    window.close()
  }

  /** Returns the transfer's ID once the requested step is done. */
  private async transfer(request: ViewTransferRequest, source: BrowserWindow): Promise<string> {
    if (request.action === 'return') return this.returnToMain(request, source)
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
        this.transfers.complete(transferId, source)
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
    if (this.savedFloating.has(request.id))
      throw new UserFacingError('This window is already open.')
    if (this.savedFloating.size >= MAX_FLOATING_WINDOWS)
      throw new UserFacingError('Close a floating window before opening another.')
    this.arriving.add(request.id)
    // Hidden until the views arrive, so that nobody edits them in both windows.
    const { window: destination } = this.open(request, true)
    return this.transfers.start({
      source,
      destination,
      views,
      copy,
      finish: () => {
        this.arriving.delete(request.id)
        destination.show()
        this.publish()
        void this.save().catch(reportUnexpectedError)
      },
      abandon: () => destination.destroy()
    })
  }

  private ensureMain(): BrowserWindow {
    const current = this.openWindows.get(MAIN_WINDOW_ID)?.window
    if (current && !current.isDestroyed()) return current
    const window = this.create()
    this.registerMainWindow(window)
    return window
  }

  private returnToMain(
    { views, activeId }: Extract<ViewTransferRequest, { action: 'return' }>,
    source: BrowserWindow
  ): string {
    const sourceId = this.windowIds.get(source.id)
    if (!sourceId || sourceId === MAIN_WINDOW_ID)
      throw new UserFacingError('Only floating windows can return tabs.')
    const destination = this.ensureMain()
    const transferId = this.transfers.start({
      source,
      destination,
      activeId,
      copy: false,
      views: views.map((view) => view.id),
      finish: () => this.focusRequested(MAIN_WINDOW_ID, source),
      abandon: () => {
        if (this.pendingReturns.delete(transferId) || destination.isDestroyed()) return
        this.ipc.send(destination, 'workspace:views-updated', {
          transferId,
          revision: 0,
          views,
          discard: true
        })
      }
    })
    const send = (): void =>
      this.ipc.send(destination, 'workspace:views-updated', {
        transferId,
        revision: 0,
        activeId,
        views
      })
    if (this.mainReady) send()
    else this.pendingReturns.set(transferId, send)
    return transferId
  }

  private focusRequested(input: unknown, callerWindow: BrowserWindow): void {
    const id = workbenchWindowIdSchema.parse(input)
    if (id === MAIN_WINDOW_ID) this.ensureMain()
    const entry = this.openWindows.get(id)
    if (!entry || entry.window.isDestroyed() || this.arriving.has(id))
      throw new UserFacingError('That window is no longer open.')
    const target = entry.window
    if (target.isMinimized()) target.restore()
    const preferredWorkArea = this.currentScreenWorkArea(callerWindow, this.workAreas())
    this.ensureWindowReachable(entry, preferredWorkArea)
    target.show()
    if (typeof target.moveTop === 'function') target.moveTop()
    target.focus()
  }

  private reportViews(input: unknown, window: BrowserWindow): void {
    const { views } = workbenchWindowViewsReportSchema.parse(input)
    const id = this.windowIds.get(window.id)
    if (!id) return
    const entry = this.openWindows.get(id)
    if (!entry || entry.window.isDestroyed()) return
    entry.views = views
    const nextName = formatWorkbenchWindowName(entry.isMain, views)
    if (entry.name !== nextName) {
      entry.name = nextName
      entry.window.setTitle(nextName)
    }
    this.publish()
  }

  /** Opens a floating window and tells whether its saved bounds were adjusted to stay reachable. */
  private open(
    request: WorkbenchWindowRequest,
    hidden = false
  ): { window: BrowserWindow; boundsAdjusted: boolean } {
    const workAreas = this.workAreas()
    const adjusted = request.bounds ? ensureReachableBounds(request.bounds, workAreas) : undefined
    const boundsChanged = Boolean(
      request.bounds && (!adjusted || !sameWindowRect(request.bounds, adjusted))
    )
    const window = this.create({ ...request, bounds: adjusted }, hidden)
    const name = formatWorkbenchWindowName(false, [])
    if (!window.isDestroyed()) window.setTitle(name)
    const entry: OpenWindow = {
      id: request.id,
      isMain: false,
      window,
      views: [],
      name
    }
    this.openWindows.set(request.id, entry)
    this.windowIds.set(window.id, request.id)
    this.savedFloating.set(request.id, { id: request.id, bounds: window.getNormalBounds() })
    window.on('close', (event) => {
      if (this.preserving || this.approved.delete(window.id)) return
      event.preventDefault()
      window.webContents.send('workspace:close-requested')
    })
    const remember = (): void => {
      if (window.isDestroyed() || this.preserving) return
      this.savedFloating.set(request.id, { id: request.id, bounds: window.getNormalBounds() })
      void this.save().catch(reportUnexpectedError)
    }
    window.on('resized', remember)
    window.on('moved', remember)
    window.on('restore', () => this.ensureWindowReachable(entry))
    window.on('closed', () => {
      this.openWindows.delete(request.id)
      this.windowIds.delete(window.id)
      if (!this.preserving) {
        this.savedFloating.delete(request.id)
        this.arriving.delete(request.id)
        void this.save().catch(reportUnexpectedError)
      }
      this.publish()
    })
    this.publish()
    return { window, boundsAdjusted: boundsChanged }
  }

  /** Keeps the saved list if quitting comes before it was restored. */
  async preserveForQuit(): Promise<void> {
    this.preserving = true
    if (!this.restored) return
    for (const entry of this.openWindows.values()) {
      if (!entry.isMain && !entry.window.isDestroyed() && this.savedFloating.has(entry.id)) {
        this.savedFloating.set(entry.id, {
          id: entry.id,
          bounds: entry.window.getNormalBounds()
        })
      }
    }
    await this.save()
  }

  private publish(): void {
    const snapshot = this.snapshot()
    const serialized = JSON.stringify(snapshot)
    if (serialized === this.lastPublishedJson) return
    this.lastPublishedJson = serialized
    this.ipc.broadcast('workspace:windows-changed', snapshot)
  }

  private save(): Promise<void> {
    const document = {
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [...this.savedFloating.values()].filter(({ id }) => !this.arriving.has(id))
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
