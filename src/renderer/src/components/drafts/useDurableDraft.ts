import { useEffect, useState, useSyncExternalStore } from 'react'
import type { z } from 'zod'
import type { Draft, DraftOwner } from '../../../../shared/drafts.ts'
import { DurableDraftController, type DraftSaveState } from './DurableDraftController.ts'

export type { DraftSaveState } from './DurableDraftController.ts'

export interface DurableDraftResult<T> {
  value: T
  setValue: (next: T | ((current: T) => T)) => void
  clear: () => Promise<void>
  flush: () => Promise<void>
  state: DraftSaveState
  conflict: Draft | null
}

/** Keeps an unfinished form or text draft in the main process, redrawing only its own field on edit. */
export function useDurableDraft<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
  owner: DraftOwner
): DurableDraftResult<T> {
  const [controller] = useState(
    () => new DurableDraftController(key, schema, fallback, owner, window.api.drafts)
  )
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)

  useEffect(() => {
    controller.updateConfig(schema, fallback, owner)
  }, [controller, schema, fallback, owner])

  useEffect(() => {
    controller.connect(key)
    const onPageHide = (): void => {
      void controller.flush()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      controller.disconnect()
    }
  }, [controller, key])

  return {
    value: snapshot.value,
    setValue: controller.setValue,
    clear: controller.clear,
    flush: controller.flush,
    state: snapshot.state,
    conflict: snapshot.conflict
  }
}
