import type { GitHubMergeOptions } from '../../../../shared/integrations/github/contracts'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useEffect, useRef, useState } from 'react'

interface RepositoryBranches {
  branches: string[]
  defaultBranch: string | null
  mergeOptions: GitHubMergeOptions | null
  loading: boolean
  error: string | null
}

export function useGitHubRepository(
  projectId: string,
  remote: string,
  refreshVersion: number
): RepositoryBranches & {
  refresh: () => Promise<void>
} {
  const key = `${projectId}:${remote}:${refreshVersion}`
  const [result, setResult] = useState<RepositoryBranches & { key: string }>({
    key: '',
    branches: [],
    defaultBranch: null,
    mergeOptions: null,
    loading: true,
    error: null
  })
  const sequence = useRef(0)
  const invalidate = useCallback((): void => {
    sequence.current++
  }, [])
  const load = useCallback((): Promise<void> => {
    const current = ++sequence.current
    return window.api.integrations.github
      .request({ action: 'repository', projectId, remote })
      .catch(() => ({ ok: false, error: unavailableMessage }) as const)
      .then((reply) => {
        if (current !== sequence.current) return
        if (reply.ok)
          setResult({
            key,
            branches: reply.branches,
            defaultBranch: reply.defaultBranch,
            mergeOptions: reply.mergeOptions,
            loading: false,
            error: null
          })
        else setResult((previous) => ({ ...previous, key, loading: false, error: reply.error }))
      })
  }, [key, projectId, remote])
  const refresh = useCallback((): Promise<void> => {
    setResult((previous) => ({ ...previous, loading: true, error: null }))
    return load()
  }, [load])
  useEffect(() => {
    if (!remote) return
    void load()
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      invalidate()
      window.removeEventListener('focus', onFocus)
    }
  }, [load, refresh, invalidate, remote])
  return result.key === key
    ? { ...result, refresh }
    : { branches: [], defaultBranch: null, mergeOptions: null, loading: true, error: null, refresh }
}
