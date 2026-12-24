import { replyError } from '../../../../shared/actionReply'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  TaskSourceAPI,
  TaskSourceSnapshot
} from '../../../../shared/integrations/taskSources/contracts'
import type { TaskSourceVendor } from '../../../../shared/integrations/taskSources/externalTask'
import { useTaskSource } from './taskSourceContext'

type Failure = { ok: false; error: string }

export interface TaskSourceControls {
  snapshot: TaskSourceSnapshot | null
  busy: boolean
  error: string | null
  run: TaskSourceAPI['request']
  /** Shows the progress and outcome of a request that only one vendor answers. */
  track: <Reply extends ({ ok: true } & TaskSourceSnapshot) | Failure>(
    request: () => Promise<Reply>
  ) => Promise<Reply | Failure>
}

export function taskSourceAPI(vendor: TaskSourceVendor): TaskSourceAPI {
  return vendor === 'github'
    ? window.api.integrations.githubIssues
    : window.api.integrations.clickup
}

export function useTaskSourceControls(named?: TaskSourceVendor): TaskSourceControls {
  const api = taskSourceAPI(useTaskSource(named).vendor)
  const [snapshot, setSnapshot] = useState<TaskSourceSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Only the newest request may replace the snapshot.
  const sequence = useRef(0)
  const track = useCallback<TaskSourceControls['track']>(async (request) => {
    const current = ++sequence.current
    setBusy(true)
    return await (async () => {
      const reply = await request()
      if (reply.ok && current === sequence.current) setSnapshot(reply)
      setError(replyError(reply))
      return reply
    })()
      .catch(() => {
        setError(unavailableMessage)
        return { ok: false, error: unavailableMessage } as const
      })
      .finally(() => {
        setBusy(false)
      })
  }, [])
  const run = useCallback<TaskSourceAPI['request']>(
    (request) => track(() => api.request(request)),
    [api, track]
  )
  useEffect(() => {
    let active = true
    const load = (): void => {
      const current = ++sequence.current
      void api
        .request({ action: 'state' })
        .then((reply) => {
          if (!active || current !== sequence.current) return
          if (reply.ok) setSnapshot(reply)
          else setError(reply.error)
        })
        .catch(() => {
          if (active) setError(unavailableMessage)
        })
    }
    load()
    const unsubscribe = api.onChanged(load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [api])
  return { snapshot, busy, error, run, track }
}
