import { draftRequestSchema, type DraftReply } from '../../shared/drafts.ts'
import { liveDraftRequestSchema, type LiveDraftReply } from '../../shared/liveDrafts.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { userMessage } from '../UserFacingError.ts'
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

export function registerLiveDrafts(ipc: TrustedIpc, drafts: LiveDrafts): void {
  ipc.handle('live-drafts:request', async (input): Promise<LiveDraftReply> => {
    const { data: request } = liveDraftRequestSchema.safeParse(input)
    return request ? drafts.request(request) : { ok: false, error: 'Invalid draft request.' }
  })
}
