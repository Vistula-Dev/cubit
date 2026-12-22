import { useCallback, useEffect, useRef, useState } from 'react'

interface RepositoryBranches {
  branches: string[]
  defaultBranch: string | null
  loading: boolean
  error: string
}

export function useGitHubRepository(
  projectId: string,
  remote: string,
  refreshVersion: number
): RepositoryBranches & {
  refresh: () => Promise<void>
} {
  const [result, setResult] = useState<RepositoryBranches & { key: string }>({
    key: '',
    branches: [],
    defaultBranch: null,
    loading: true,
    error: ''
  })
  const sequence = useRef(0)
  const invalidate = useCallback((): void => {
    sequence.current++
  }, [])
  const refresh = useCallback(async (): Promise<void> => {
    const current = ++sequence.current
    setResult((previous) => ({ ...previous, loading: true, error: '' }))
    const fail = (error: string): void => {
      if (current === sequence.current)
        setResult((previous) => ({
          ...previous,
          key: `${projectId}:${remote}`,
          loading: false,
          error
        }))
    }
    try {
      const reply = await window.api.integrations.github.request({
        action: 'repository',
        projectId,
        remote
      })
      if (current !== sequence.current) return
      if (!reply.ok) return fail(reply.error)
      setResult({
        key: `${projectId}:${remote}`,
        branches: reply.branches,
        defaultBranch: reply.defaultBranch,
        loading: false,
        error: ''
      })
    } catch {
      fail('GitHub controls could not load. Fully close and reopen Cubit, then retry.')
    }
  }, [projectId, remote])
  useEffect(() => {
    if (!remote) return
    const initialRefresh = setTimeout(() => void refresh(), 0)
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      clearTimeout(initialRefresh)
      invalidate()
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh, refreshVersion, invalidate, remote])
  return result.key === `${projectId}:${remote}`
    ? { ...result, refresh }
    : { branches: [], defaultBranch: null, loading: true, error: '', refresh }
}
