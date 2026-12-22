import { useCallback, useEffect, useState } from 'react'
import type { AppUpdateRequest, AppUpdateState } from '../../../../shared/appUpdates'

interface AppUpdate {
  state: AppUpdateState | null
  request: (request: AppUpdateRequest) => Promise<void>
}

/** Mirrors the main-process updater state, which is pushed to every window as it changes. */
export function useAppUpdate(): AppUpdate {
  const [state, setState] = useState<AppUpdateState | null>(null)
  const request = useCallback(async (request: AppUpdateRequest): Promise<void> => {
    try {
      setState(await window.api.appUpdates.request(request))
    } catch {
      /* Outside Electron there is nothing to update. */
    }
  }, [])
  useEffect(() => {
    const initial = setTimeout(() => void request('state'), 0)
    const unsubscribe = window.api.appUpdates.onState(setState)
    return () => {
      clearTimeout(initial)
      unsubscribe()
    }
  }, [request])
  return { state, request }
}
