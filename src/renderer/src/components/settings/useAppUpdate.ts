import { useCallback, useEffect, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type { AppUpdateRequest, AppUpdateState } from '../../../../shared/appUpdates'
import { unavailableMessage } from '../../utils/useTrackedRequest'

interface AppUpdate {
  state: AppUpdateState | null
  error: string | null
  request: (action: AppUpdateRequest['action']) => Promise<void>
}

/** Mirrors the main-process updater state, which is pushed to every window as it changes. */
export function useAppUpdate(): AppUpdate {
  const [state, setState] = useState<AppUpdateState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const request = useCallback(
    (action: AppUpdateRequest['action']): Promise<void> =>
      window.api.appUpdates.request({ action }).then(
        (reply) => {
          setState(reply.state)
          setError(replyError(reply))
        },
        () => setError(unavailableMessage)
      ),
    []
  )
  useEffect(() => {
    const unsubscribe = window.api.appUpdates.onState(setState)
    void request('state')
    return unsubscribe
  }, [request])
  return { state, error, request }
}
