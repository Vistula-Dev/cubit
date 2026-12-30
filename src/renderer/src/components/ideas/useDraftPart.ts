import { useSyncExternalStore } from 'react'
import type { SpecificationDraft } from '../../../../shared/ideas/specificationDraft'
import type { SpecificationDraftStore } from './SpecificationDraftStore'

/** One part of a draft. Redraws only when that part changes, so `read` must not build new objects. */
export function useDraftPart<T>(
  store: SpecificationDraftStore,
  read: (draft: SpecificationDraft) => T
): T {
  return useSyncExternalStore(store.subscribe, () => read(store.getValue()))
}
