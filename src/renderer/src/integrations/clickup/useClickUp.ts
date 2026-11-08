import { useTaskSource } from '../TaskSourceContext'
import type { ExternalTask } from '../../../../shared/taskSources'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ClickUpReply,
  ClickUpRequest
} from '../../../../shared/integrations/clickup/contracts'

export const buttonClass =
  '!bg-foreground !text-background disabled:!bg-background-secondary disabled:!text-foreground-secondary disabled:opacity-100'
export const secondaryClass = '!bg-background-secondary !text-foreground disabled:opacity-50'
export const inputClasses = {
  input: '!bg-background !text-foreground !border-foreground-secondary/40',
  label: '!text-foreground',
  description: '!text-foreground-secondary',
  dropdown: '!bg-background !text-foreground',
  option: '!text-foreground'
}
export type ClickUpSnapshot = Extract<ClickUpReply, { ok: true }>

export function useClickUp(vendorOverride?: ExternalTask['vendor']): {
  snapshot: ClickUpSnapshot | null
  busy: boolean
  error: string
  run: (request: ClickUpRequest) => Promise<ClickUpReply>
} {
  const source = useTaskSource()
  const vendor = vendorOverride ?? source.vendor
  const api =
    vendor === 'github' ? window.api.integrations.githubIssues : window.api.integrations.clickup
  const [snapshot, setSnapshot] = useState<ClickUpSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const run = useCallback(
    async (request: ClickUpRequest): Promise<ClickUpReply> => {
      const current = ++sequence.current
      if (request.action !== 'state') setBusy(true)
      try {
        const reply = await api.request(request)
        if (current === sequence.current) {
          if (reply.ok) {
            setSnapshot(reply)
            setError('')
          } else setError(reply.error)
        }
        if (!reply.ok && request.action !== 'state') setError(reply.error)
        if (reply.ok && request.action !== 'state') setError('')
        return reply
      } catch {
        const error = 'Tracker controls unavailable. Restart Cubit and retry.'
        setError(error)
        return { ok: false, error }
      } finally {
        if (request.action !== 'state') setBusy(false)
      }
    },
    [api]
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
          if (active) setError('Tracker controls unavailable. Restart Cubit and retry.')
        })
    }
    load()
    const unsubscribe = api.onChanged(load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [api])
  return { snapshot, busy, error, run }
}
