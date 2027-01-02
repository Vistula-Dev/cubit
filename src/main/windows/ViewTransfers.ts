import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { ShownViews, TransferredView, ViewsUpdate } from '../../shared/workbenchWindows.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** How long either window may take to answer before the transfer is given up. */
export const transferTimeoutMs = 30_000

export interface ViewTransfer {
  source: BrowserWindow
  destination: BrowserWindow
  /** IDs of the views as the destination knows them. */
  views: string[]
  copy: boolean
  activeId?: string
  /** Makes the destination permanent once the source has let the views go. */
  finish: () => void
  /** Undoes what the transfer did to the destination. */
  abandon: () => void
}

interface PendingTransfer extends ViewTransfer {
  revision: number
  /** Settles when the destination shows this revision, or when the transfer fails. */
  shown: PromiseWithResolvers<void>
  confirmed: boolean
  failure?: UserFacingError
  unsubscribe?: () => void
  timer?: ReturnType<typeof setTimeout>
}

function awaitDestination(): PromiseWithResolvers<void> {
  const shown = Promise.withResolvers<void>()
  // A failure may come before the source asks for the answer.
  shown.promise.catch(() => undefined)
  return shown
}

/** Moves or copies views between windows. The source keeps them until the destination shows them. */
export class ViewTransfers {
  private readonly transfers = new Map<string, PendingTransfer>()
  private readonly send: (destination: BrowserWindow, update: ViewsUpdate) => void

  constructor(send: (destination: BrowserWindow, update: ViewsUpdate) => void) {
    this.send = send
  }

  start(transfer: ViewTransfer): string {
    const id = randomUUID()
    const pending: PendingTransfer = {
      ...transfer,
      revision: 0,
      shown: awaitDestination(),
      confirmed: false
    }
    this.transfers.set(id, pending)
    this.restartTimer(id, pending)
    const { source, destination } = transfer
    const contents = destination.webContents
    const loadFailed = (
      _event: Electron.Event,
      _code: number,
      _description: string,
      _url: string,
      isMainFrame: boolean
    ): void => {
      if (isMainFrame) this.fail(id, 'The new window could not load.')
    }
    const gone = (): void => this.fail(id, 'The new window stopped unexpectedly.')
    const closed = (): void => this.fail(id, 'The new window was closed.')
    const sourceClosed = (): void => {
      this.fail(id, 'The original window was closed.')
      this.transfers.delete(id)
    }
    contents.on('did-fail-load', loadFailed)
    contents.on('render-process-gone', gone)
    destination.on('closed', closed)
    source.once('closed', sourceClosed)
    pending.unsubscribe = () => {
      contents.off('did-fail-load', loadFailed)
      contents.off('render-process-gone', gone)
      destination.off('closed', closed)
      source.off('closed', sourceClosed)
    }
    return id
  }

  wait(id: string, source: BrowserWindow): Promise<void> {
    return this.find(id, source).shown.promise
  }

  update(id: string, source: BrowserWindow, views: TransferredView[]): Promise<void> {
    const transfer = this.find(id, source)
    if (transfer.failure) throw transfer.failure
    transfer.revision += 1
    transfer.views = views.map((view) => view.id)
    transfer.confirmed = false
    transfer.shown = awaitDestination()
    this.restartTimer(id, transfer)
    this.send(transfer.destination, {
      ...(transfer.activeId && { transferId: id, activeId: transfer.activeId }),
      revision: transfer.revision,
      views
    })
    return transfer.shown.promise
  }

  /** Ignores windows without a transfer, such as restored ones, and outdated revisions. */
  shown(destination: BrowserWindow, { transferId, revision, views }: ShownViews): void {
    for (const [id, transfer] of this.transfers) {
      if ((transfer.activeId ? id : undefined) !== transferId) continue
      if (transfer.destination !== destination || transfer.revision !== revision) continue
      if (transfer.failure || transfer.confirmed) continue
      if (!transfer.views.every((view) => views.includes(view))) {
        this.fail(id, 'The new window could not show every view.')
        continue
      }
      transfer.confirmed = true
      this.restartTimer(id, transfer)
      transfer.shown.resolve()
    }
  }

  complete(id: string, source: BrowserWindow): void {
    const transfer = this.find(id, source)
    if (transfer.failure) throw transfer.failure
    if (!transfer.confirmed)
      throw new UserFacingError('The new window does not show the views yet.')
    clearTimeout(transfer.timer)
    transfer.unsubscribe?.()
    // The source may close from here on without taking the views along.
    this.transfers.delete(id)
    transfer.finish()
  }

  cancel(id: string, source: BrowserWindow): void {
    this.find(id, source).unsubscribe?.()
    this.fail(id, 'The transfer was canceled.')
    this.transfers.delete(id)
  }

  private find(id: string, source: BrowserWindow): PendingTransfer {
    const transfer = this.transfers.get(id)
    if (transfer?.source !== source) throw new UserFacingError('This transfer has already ended.')
    return transfer
  }

  /** Keeps the reason until the source has read it and cancels. */
  private fail(id: string, reason: string): void {
    const transfer = this.transfers.get(id)
    if (!transfer || transfer.failure) return
    clearTimeout(transfer.timer)
    transfer.failure = new UserFacingError(reason)
    transfer.shown.reject(transfer.failure)
    transfer.abandon()
  }

  private restartTimer(id: string, transfer: PendingTransfer): void {
    clearTimeout(transfer.timer)
    transfer.timer = setTimeout(
      () => this.fail(id, 'The new window did not answer in time.'),
      transferTimeoutMs
    )
  }
}
