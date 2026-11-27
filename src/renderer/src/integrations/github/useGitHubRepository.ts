import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitHubMergeOptions } from '../../../../shared/integrations/github/contracts'

interface RepositoryBranches {
  branches: string[]
  defaultBranch: string | null
  mergeOptions: GitHubMergeOptions | null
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
    mergeOptions: null,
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
    let failure = 'GitHub controls could not load. Fully close and reopen Cubit, then retry.'
    try {
      const reply = await window.api.integrations.github.request({
        action: 'repository',
        projectId,
        remote
      })
      if (current !== sequence.current) return
      if (!reply.ok || !reply.branches || !reply.defaultBranch) {
        failure = !reply.ok
          ? reply.error
          : 'GitHub did not return the repository branches. Retry to load them.'
        throw new Error(failure)
      }
      setResult({
        key: `${projectId}:${remote}`,
        branches: reply.branches,
        defaultBranch: reply.defaultBranch,
        mergeOptions: reply.mergeOptions ?? null,
        loading: false,
        error: ''
      })
    } catch {
      if (current === sequence.current)
        setResult((previous) => ({
          ...previous,
          key: `${projectId}:${remote}`,
          loading: false,
          error: failure
        }))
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
    : { branches: [], defaultBranch: null, mergeOptions: null, loading: true, error: '', refresh }
}
