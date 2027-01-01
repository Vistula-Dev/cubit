import type { BrowserWindow } from 'electron'
import { draftRequestSchema, type DraftReply } from '../../shared/drafts.ts'
import { liveDraftRequestSchema, type LiveDraftReply } from '../../shared/liveDrafts.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import type { DraftStore } from './DraftStore.ts'
import type { LiveDrafts } from './LiveDrafts.ts'

export function registerDrafts(ipc: TrustedIpc, store: DraftStore): void {
  store.subscribe((drafts) => ipc.broadcast('drafts:changed', { drafts }))
  ipc.handle('drafts:request', async (input): Promise<DraftReply> => {
    const { data: request } = draftRequestSchema.safeParse(input)
    if (!request) return { ok: false, error: 'Invalid draft request.' }
    try {
      switch (request.action) {
        case 'list':
          return { ok: true, drafts: await store.list() }
        case 'read':
          return { ok: true, draft: await store.read(request.key) }
        case 'save': {
          const result = await store.save(request.draft, {
            expectedUpdatedAt: request.expectedUpdatedAt
          })
          if (!result.ok) {
            return {
              ok: false,
              conflict: true,
              draft: result.draft,
              error: 'A newer version of this draft was saved in another window.'
            }
          }
          return { ok: true, draft: result.draft }
        }
        case 'remove':
          await store.remove(request.key)
          return { ok: true }
      }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(
          error,
          'Draft request could not be completed. Check file permissions and available disk space.'
        )
      }
    }
  })
}

/** `quitting` tells whether all windows are about to close, which must not be held up. */
export function registerLiveDrafts(
  ipc: Pick<TrustedIpc, 'handle'>,
  drafts: LiveDrafts,
  quitting: () => boolean
): void {
  const followed = new WeakSet<BrowserWindow>()
  // A page that closes, reloads or crashes can no longer finish what it reads or sends.
  const follow = (window: BrowserWindow): void => {
    if (followed.has(window)) return
    followed.add(window)
    const { id } = window
    const release = (): void => void drafts.release(id).catch(reportUnexpectedError)
    window.on('close', (event) => {
      if (event.defaultPrevented || quitting()) return
      const finished = drafts.finishWork(id)
      if (!finished) return
      event.preventDefault()
      void finished.then(() => {
        if (!window.isDestroyed()) window.close()
      })
    })
    window.on('closed', release)
    window.webContents.on('did-navigate', release)
    window.webContents.on('render-process-gone', release)
  }
  ipc.handle('live-drafts:request', async (input, window): Promise<LiveDraftReply> => {
    follow(window)
    const { data: request } = liveDraftRequestSchema.safeParse(input)
    return request
      ? drafts.request(request, window.id)
      : { ok: false, error: 'Invalid draft request.' }
  })
}
