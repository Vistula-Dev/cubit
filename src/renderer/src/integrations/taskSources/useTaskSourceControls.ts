import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  TaskSourceAPI,
  TaskSourceSnapshot
} from '../../../../shared/integrations/taskSources/contracts'
import type { ExternalTask } from '../../../../shared/integrations/taskSources/externalTask'
import { useTaskSource } from './TaskSourceContext'

const unavailable = 'Tracker controls unavailable. Restart Cubit and retry.'
type Failure = { ok: false; error: string }

export interface TaskSourceControls {
  snapshot: TaskSourceSnapshot | null
  busy: boolean
  error: string
  run: TaskSourceAPI['request']
  /** Shows the progress and outcome of a request that only one vendor answers. */
  track: <Reply extends ({ ok: true } & TaskSourceSnapshot) | Failure>(
    request: () => Promise<Reply>
  ) => Promise<Reply | Failure>
}

export function taskSourceAPI(vendor: ExternalTask['vendor']): TaskSourceAPI {
  return vendor === 'github'
    ? window.api.integrations.githubIssues
    : window.api.integrations.clickup
}

export function useTaskSourceControls(vendorOverride?: ExternalTask['vendor']): TaskSourceControls {
  const source = useTaskSource()
  const api = taskSourceAPI(vendorOverride ?? source.vendor)
  const [snapshot, setSnapshot] = useState<TaskSourceSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Only the newest request may replace the snapshot.
  const sequence = useRef(0)
  const track = useCallback<TaskSourceControls['track']>(async (request) => {
    const current = ++sequence.current
    setBusy(true)
    try {
      const reply = await request()
      if (reply.ok && current === sequence.current) setSnapshot(reply)
      setError(reply.ok ? '' : reply.error)
      return reply
    } catch {
      setError(unavailable)
      return { ok: false, error: unavailable }
    } finally {
      setBusy(false)
    }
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
          if (active) setError(unavailable)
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
