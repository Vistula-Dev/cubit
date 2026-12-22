import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitHubReply, GitHubRequest } from '../../../../shared/integrations/github/contracts'

export const githubButtonClass = '!bg-foreground !text-background disabled:opacity-50'
export const githubSecondaryButtonClass =
  '!bg-background-secondary !text-foreground hover:!bg-background disabled:opacity-50'
export const githubInputClasses = {
  input: '!bg-background !text-foreground !border-foreground-secondary/40',
  label: '!text-foreground',
  description: '!text-foreground-secondary'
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
      reply = { ok: false, error: 'GitHub integration is unavailable. Restart Cubit and retry.' }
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
    window.addEventListener('github:changed', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('github:changed', onFocus)
    }
  }, [refresh, interval, enabled])
  return { reply: result?.key === key ? result.reply : null, refresh }
}

export function useGitHubAction(): {
  busy: boolean
  error: string
  run: <Request extends GitHubRequest>(request: Request) => Promise<GitHubReply<Request['action']>>
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async <Request extends GitHubRequest>(
    request: Request
  ): Promise<GitHubReply<Request['action']>> => {
    setBusy(true)
    setError('')
    try {
      const reply = await window.api.integrations.github.request(request)
      if (!reply.ok) setError(reply.error)
      else window.dispatchEvent(new Event('github:changed'))
      return reply
    } catch {
      const error = 'GitHub action could not complete. Refresh before retrying.'
      setError(error)
      return { ok: false, error }
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
