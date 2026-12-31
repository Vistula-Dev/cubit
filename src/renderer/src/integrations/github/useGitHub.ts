import { useCallback, useEffect, useRef, useState } from 'react'
import { unavailableMessage, useTrackedRequest } from '../../utils/useTrackedRequest'
import type {
  GitHubBinding,
  GitHubReply,
  GitHubRequest
} from '../../../../shared/integrations/github/contracts'

/** A saved binding is connected only while its configured push remote still matches. */
export function connectedGitHubBinding(reply: GitHubReply<'project'> | null): GitHubBinding | null {
  if (!reply?.ok || !reply.binding) return null
  const { binding, remotes } = reply
  return remotes.some(
    (remote) =>
      remote.name === binding.remote &&
      remote.owner.toLowerCase() === binding.owner.toLowerCase() &&
      remote.repository.toLowerCase() === binding.repository.toLowerCase()
  )
    ? binding
    : null
}

export function useGitHubResource<Request extends GitHubRequest>(
  request: Request,
  interval = 0,
  enabled = true
): {
  reply: GitHubReply<Request['action']> | null
  refresh: () => Promise<void>
} {
  const key = JSON.stringify(request)
  type Reply = GitHubReply<Request['action']>
  const [result, setResult] = useState<{ key: string; reply: Reply } | null>(null)
  const sequence = useRef(0)
  const refresh = useCallback(async (): Promise<void> => {
    const current = ++sequence.current
    let reply: Reply
    try {
      reply = await window.api.integrations.github.request(JSON.parse(key) as Request)
    } catch {
      reply = { ok: false, error: unavailableMessage }
    }
    if (current === sequence.current) setResult({ key, reply })
  }, [key])
  useEffect(() => {
    if (!enabled) return
    void refresh()
    const timer = interval
      ? setInterval(() => {
          if (document.visibilityState === 'visible') void refresh()
        }, interval)
      : undefined
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    const unsubscribe = window.api.integrations.github.onChanged(onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      unsubscribe()
    }
  }, [refresh, interval, enabled])
  return { reply: result?.key === key ? result.reply : null, refresh }
}

export function useGitHubAction(): {
  busy: boolean
  error: string | null
  /** Resolves with the reply, or with null when the request failed and `error` says why. */
  run: <Request extends GitHubRequest>(
    request: Request
  ) => Promise<Extract<GitHubReply<Request['action']>, { ok: true }> | null>
} {
  const { busy, error, track } = useTrackedRequest()
  return {
    busy,
    error,
    run: (request) => track(() => window.api.integrations.github.request(request))
  }
}
