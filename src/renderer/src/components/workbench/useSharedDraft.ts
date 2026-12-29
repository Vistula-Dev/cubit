import { useCallback, useSyncExternalStore } from 'react'
import type { z } from 'zod'
import type { JsonValue } from '../../../../shared/drafts.ts'
import { liveDraftKey, type LiveDraftDocument } from '../../../../shared/liveDrafts.ts'
import { SharedDraft } from './SharedDraft.ts'

// Drafts outlive their views, so typing that is still being sent survives a closed or moved tab.
const drafts = new Map<string, SharedDraft>()

/** This window's copy of the live draft of a document. */
export function sharedDraft(document: LiveDraftDocument): SharedDraft {
  const key = liveDraftKey(document)
  let draft = drafts.get(key)
  if (!draft) {
    if (!drafts.size) {
      window.api.liveDrafts.onChanged((change) =>
        drafts.get(liveDraftKey(change.document))?.receive(change)
      )
      window.addEventListener('pagehide', () => drafts.forEach((draft) => void draft.flush()))
    }
    draft = new SharedDraft(document, window.api.liveDrafts.request)
    drafts.set(key, draft)
    void draft.load()
  }
  return draft
}

/** One field of a live draft, or its saved value. Redraws only when that field changes. */
export function useSharedDraft<T extends JsonValue>(
  draft: SharedDraft,
  field: string,
  schema: z.ZodType<T>,
  saved: T
): [T, (value: T) => void] {
  const stored = useSyncExternalStore(draft.subscribe, () => draft.read(field))
  const { data } = schema.safeParse(stored)
  const setValue = useCallback(
    (value: T) => draft.setValue(field, value, saved),
    [draft, field, saved]
  )
  return [data ?? saved, setValue]
}
