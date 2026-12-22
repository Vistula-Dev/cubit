import { useCallback, useEffect, useState } from 'react'
import type { AppUpdateRequest, AppUpdateState } from '../../../../shared/appUpdates'

interface AppUpdate {
  state: AppUpdateState | null
  request: (action: AppUpdateRequest['action']) => Promise<void>
}

/** Mirrors the main-process updater state, which is pushed to every window as it changes. */
export function useAppUpdate(): AppUpdate {
  const [state, setState] = useState<AppUpdateState | null>(null)
  const request = useCallback(
    (action: AppUpdateRequest['action']): Promise<void> =>
      window.api.appUpdates.request({ action }).then(setState, () => {
        /* Outside Electron there is nothing to update. */
      }),
    []
  )
  useEffect(() => {
    const unsubscribe = window.api.appUpdates.onState(setState)
    void request('state')
    return unsubscribe
  }, [request])
  return { state, request }
}
